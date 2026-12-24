import {
  OpenproviderAuthError,
  OpenproviderRateLimitError,
  OpenproviderUnavailableError,
  mapOpenproviderError,
  opEnvelope,
} from './errors.js';
import { DEFAULT_BASE_URL, networkErrorCode, parseRetryAfterMs } from './client.js';

/** Minimal structural logger type — matches the pino instance used elsewhere. */
export interface TokenManagerLogger {
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
}

export interface TokenCache {
  get(tenantId: string): Promise<{ token: string; expiresAt: Date } | null>;
  set(tenantId: string, value: { token: string; expiresAt: Date }): void | Promise<void>;
  clear(tenantId: string): void | Promise<void>;
}

export interface TokenManagerConfig {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  fetchCredentials: (tenantId: string) => Promise<{ username: string; password: string }>;
  cache: TokenCache;
  defaultTtlMs?: number;
  logger?: TokenManagerLogger;
  /**
   * Backoff schedule for retrying a non-terminal 5xx on /auth/login. Its length
   * is the retry budget. Overridable so tests don't sleep for real.
   */
  retryBackoffMs?: number[];
  /** Abort timeout (ms) for one login attempt. Defaults to 30s. */
  loginTimeoutMs?: number;
}

export interface OpenproviderTokenManager {
  getToken(tenantId: string): Promise<string>;
  invalidate(tenantId: string): Promise<void>;
  /**
   * Replaces a token Openprovider has rejected. Calls that failed with the same
   * token share one login: whoever comes second gets the already renewed token.
   */
  refresh(tenantId: string, rejectedToken: string): Promise<string>;
}

const DEFAULT_TTL = 12 * 60 * 60 * 1000; // 12h, conservative
/** Mirrors the authenticated client's 5xx backoff (src/openprovider/client.ts). */
const DEFAULT_RETRY_BACKOFF_MS = [250, 1000, 4000];
const DEFAULT_LOGIN_TIMEOUT_MS = 30_000;
const INVALID_CREDENTIALS =
  'Openprovider rejected the username or password. Check OPENPROVIDER_USERNAME and OPENPROVIDER_PASSWORD in the MCP client configuration and restart the server.';
/** How long a refused login or a rejected new token is remembered, so a list of calls does not become a list of bad logins. */
const REFUSED_LOGIN_TTL_MS = 60_000;
/** Openprovider's own block after too many calls. */
const RATE_LIMIT_BLOCK_MS = 5 * 60_000;

export function createOpenproviderTokenManager(
  config: TokenManagerConfig,
): OpenproviderTokenManager {
  const baseUrl = config.baseUrl ?? DEFAULT_BASE_URL;
  const fetcher = config.fetchImpl ?? fetch;
  const inflight = new Map<string, Promise<string>>();
  const loginTimeoutMs = config.loginTimeoutMs ?? DEFAULT_LOGIN_TIMEOUT_MS;

  async function sendLogin(creds: { username: string; password: string }): Promise<Response> {
    try {
      return await fetcher(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: creds.username, password: creds.password }),
        signal: AbortSignal.timeout(loginTimeoutMs),
      });
    } catch (err) {
      const timedOut = err instanceof Error && err.name === 'TimeoutError';
      const cause = [err instanceof Error ? err.message : String(err), networkErrorCode(err)]
        .filter(Boolean)
        .join(', ');
      throw new OpenproviderUnavailableError(
        timedOut
          ? `Openprovider login timed out after ${loginTimeoutMs}ms.`
          : `Could not reach ${new URL(baseUrl).host} to log in: ${cause}`,
        'openprovider_unreachable',
      );
    }
  }

  async function login(tenantId: string, attempt = 0): Promise<string> {
    const creds = await config.fetchCredentials(tenantId);
    const startedAt = Date.now();
    const res = await sendLogin(creds);
    const durationMs = Date.now() - startedAt;
    // Read the body as text first. The previous implementation used
    // `res.json().catch(() => ({}))`, which silently swallowed any non-JSON
    // error page — so an upstream 5xx surfaced as a bare `login failed: 500`
    // with no code, no desc and no log line, leaving nothing to diagnose.
    const text = await res.text().catch(() => '');
    let body: { code?: number; desc?: string; data?: { token?: string } } = {};
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      // Non-JSON body (e.g. an HTML gateway error) — keep `text` for the message.
    }

    // Openprovider reports bad credentials as code 196, sometimes with a non-401 status
    // (observed HTTP 500) or even a 200 envelope. Map it explicitly.
    if (body.code === 196 || (res.status === 401 && !body.code)) {
      config.logger?.error(
        {
          event: 'op_login_invalid_credentials',
          tenantId,
          status: res.status,
          opCode: body.code,
          opDesc: body.desc,
          durationMs,
        },
        'openprovider login rejected the credentials',
      );
      throw new OpenproviderAuthError(INVALID_CREDENTIALS);
    }

    const limited = mapOpenproviderError(res.status, body.code, body.desc, '');
    if (res.status === 429 || limited.code === 'rate_limited') {
      // A numbered block lasts five minutes, whatever Retry-After says.
      const wait = Math.max(
        parseRetryAfterMs(res.headers.get('retry-after')) ?? RATE_LIMIT_BLOCK_MS,
        body.code ? RATE_LIMIT_BLOCK_MS : 0,
      );
      const until = new Date(Date.now() + wait).toISOString().slice(11, 16);
      throw new OpenproviderRateLimitError(
        `Openprovider login failed: ${limited.message} The next login is possible after ${until} UTC.`,
        wait,
      );
    }

    if (res.status >= 500) {
      // Mirror the authenticated client's 5xx policy (see client.ts): OP returns
      // deterministic business errors as 500, which must fail fast, while genuine
      // outages are worth retrying. Login previously did neither.
      const { opCode, opDesc } = opEnvelope(text);
      const info = mapOpenproviderError(res.status, opCode, opDesc, text);
      const schedule = config.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;
      if (!info.terminal && attempt < schedule.length) {
        const backoff = schedule[attempt] ?? 4000;
        config.logger?.warn(
          {
            event: 'op_login_retry',
            tenantId,
            status: res.status,
            opCode,
            opDesc,
            attempt: attempt + 1,
            backoffMs: backoff,
            durationMs,
          },
          'openprovider login 5xx — retrying',
        );
        await new Promise((r) => setTimeout(r, backoff));
        return login(tenantId, attempt + 1);
      }
      config.logger?.error(
        {
          event: 'op_login_failed',
          tenantId,
          baseUrl,
          status: res.status,
          opCode,
          opDesc,
          // Bounded slice of the raw body — the single most useful field when OP
          // returns a 5xx that is neither 196 nor a known business code.
          responseBody: text.slice(0, 500),
          terminal: info.terminal,
          attempt: attempt + 1,
          durationMs,
        },
        info.terminal
          ? 'openprovider login 5xx business error'
          : 'openprovider login 5xx exhausted retries',
      );
      throw new OpenproviderUnavailableError(
        `Openprovider login failed: ${info.message}`,
        info.code,
        opCode,
      );
    }

    if (!res.ok) {
      const { opCode, opDesc } = opEnvelope(text);
      const info = mapOpenproviderError(res.status, opCode, opDesc, text);
      throw new OpenproviderUnavailableError(
        `Openprovider login failed: ${info.message}`,
        info.code,
        opCode,
      );
    }
    const token = body.data?.token;
    if (!token) {
      // Openprovider can refuse a login inside an HTTP 200 (for example 10006, 2FA enabled).
      const info = mapOpenproviderError(res.status, body.code, body.desc, '');
      throw new OpenproviderUnavailableError(
        body.code
          ? `Openprovider login failed: ${info.message}`
          : 'Openprovider login failed: the answer had no token.',
        info.code,
        body.code,
      );
    }
    const expiresAt = new Date(Date.now() + (config.defaultTtlMs ?? DEFAULT_TTL));
    await config.cache.set(tenantId, { token, expiresAt });
    return token;
  }

  const refused = new Map<string, { error: Error; until: number }>();
  /** The token that replaced a rejected one. */
  const renewed = new Map<string, { token: string; until: number }>();

  /** True when logging in again with the same credentials cannot help. */
  function isRefusal(err: unknown): err is Error {
    return (
      err instanceof OpenproviderAuthError ||
      err instanceof OpenproviderRateLimitError ||
      (err instanceof OpenproviderUnavailableError && err.opCode !== undefined && err.opCode !== 0)
    );
  }

  function loginOnce(tenantId: string): Promise<string> {
    const existing = inflight.get(tenantId);
    if (existing) return existing;
    const last = refused.get(tenantId);
    if (last && last.until > Date.now()) return Promise.reject(last.error);
    const p = login(tenantId)
      .catch((err: unknown) => {
        if (isRefusal(err)) {
          const wait =
            err instanceof OpenproviderRateLimitError ? err.retryAfterMs : REFUSED_LOGIN_TTL_MS;
          refused.set(tenantId, { error: err, until: Date.now() + (wait ?? RATE_LIMIT_BLOCK_MS) });
        }
        throw err;
      })
      .finally(() => inflight.delete(tenantId));
    inflight.set(tenantId, p);
    return p;
  }

  return {
    async getToken(tenantId) {
      const cached = await config.cache.get(tenantId);
      if (cached && cached.expiresAt.getTime() > Date.now()) return cached.token;
      return loginOnce(tenantId);
    },
    async refresh(tenantId, rejectedToken) {
      const cached = await config.cache.get(tenantId);
      if (cached && cached.token !== rejectedToken) return cached.token;
      const last = renewed.get(tenantId);
      if (last?.token === rejectedToken && last.until > Date.now()) {
        throw new OpenproviderAuthError(
          'Openprovider accepts the login of this account but rejects the new session. Check that this API user is active and allowed to use the API. The next login is tried in a minute.',
        );
      }
      await config.cache.clear(tenantId);
      const token = await loginOnce(tenantId);
      renewed.set(tenantId, { token, until: Date.now() + REFUSED_LOGIN_TTL_MS });
      return token;
    },
    async invalidate(tenantId) {
      await config.cache.clear(tenantId);
    },
  };
}
