import { domainToASCII } from 'node:url';
import {
  OpenproviderAuthError,
  OpenproviderRateLimitError,
  OpenproviderUnavailableError,
  OpenproviderClientError,
  isRefusal,
  mapOpenproviderError,
  type UpstreamErrorInfo,
  opEnvelope,
} from './errors.js';
import { callContext } from '../call-context.js';
import { REDACTED, redactSensitive } from '../observability/redact.js';
import { omitKeys, stripDomainSecrets } from './redact-response.js';
import {
  CheckDomainArgs,
  type CheckDomainResult,
  readCheckDomainResult,
  ListDomainsArgs,
  DeleteDomainArgs,
  GetDomainArgs,
  GetAuthcodeArgs,
  ListDnsZonesArgs,
  GetDnsZoneArgs,
  DeleteDnsZoneArgs,
  ListDnsZoneRecordsArgs,
  ListNameserversArgs,
  ListNsGroupsArgs,
  ListDnsTemplatesArgs,
  ListTldsArgs,
  GetTldArgs,
  ListSslProductsArgs,
  ListSslOrdersArgs,
  ListCustomersArgs,
  ListEmailTemplatesArgs,
  ListEmailVerificationDomainsArgs,
  ListDmarcArgs,
  SpamExpertsDomainArg,
  ListLicensesArgs,
  ListLicenseItemsArgs,
  ListPleskLicensesArgs,
  ListContactsArgs,
  RegisterDomainArgs,
  UpdateDomainArgs,
  CreateContactArgs,
  UpdateContactArgs,
  SuggestDomainArgs,
  ResetAuthcodeArgs,
  ApproveTransferArgs,
  RenewDomainArgs,
  TransferDomainArgs,
  TradeDomainArgs,
  RestoreDomainArgs,
  RestartDomainOperationArgs,
  CreateDnsZoneArgs,
  UpdateDnsZoneArgs,
  CreateNameserverArgs,
  UpdateNameserverArgs,
  CreateNsGroupArgs,
  UpdateNsGroupArgs,
  CreateDnsTemplateArgs,
  CreateDomainTokenArgs,
  GetDomainPriceArgs,
  CreateTagArgs,
  DeleteTagArgs,
  GetSslApproverEmailsArgs,
  CreateSslOrderArgs,
  UpdateSslOrderArgs,
  ReissueSslOrderArgs,
  RenewSslOrderArgs,
  CancelSslOrderArgs,
  UpdateSslApproverEmailArgs,
  ResendSslApproverEmailArgs,
  CreateCsrArgs,
  DecodeCsrArgs,
  CreateSslOtpTokenArgs,
  CreateCustomerArgs,
  UpdateCustomerArgs,
  CreateEmailTemplateArgs,
  UpdateEmailTemplateArgs,
  StartEmailVerificationArgs,
  RestartEmailVerificationArgs,
  GetDmarcArgs,
  CreateDmarcArgs,
  RetryDmarcArgs,
  DmarcSsoLoginArgs,
  SpamExpertsLoginUrlArgs,
  CreateSpamExpertsDomainArgs,
  UpdateSpamExpertsDomainArgs,
  CreatePleskLicenseArgs,
  UpdatePleskLicenseArgs,
  ResetPleskHwidArgs,
} from './types.js';

/** Minimal logger surface — accepts pino, console, or anything else with these four methods. */
export interface ClientLogger {
  debug(obj: object, msg?: string): void;
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

export interface OpenproviderClientConfig {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** When set, every OP request emits a structured log line (success at debug, failures at warn/error). */
  logger?: ClientLogger;
  /**
   * Called when Openprovider rejects the bearer token. Returns a fresh one, and
   * the request is sent once more with it. A 401 means the request was not
   * processed, so this is safe for writes too. Without it a 401 is thrown.
   */
  refreshToken?: (rejectedToken: string) => Promise<string>;
  /** Backoff schedule (ms) between retries of a safe request. Its length is the retry budget. */
  retryBackoffMs?: number[];
  /** Abort timeout (ms) for one attempt. A safe request is also not retried after this long. */
  requestTimeoutMs?: number;
  /**
   * Longer abort timeout (ms) for slow registry write operations
   * (register/renew/transfer/trade/restore). Some ccTLD registries process
   * these synchronously for well over the 60s default, so the normal
   * AbortController would cut a legitimate registration. Defaults to 110s.
   */
  slowWriteTimeoutMs?: number;
  /**
   * Requests in flight at once, 50 by default. Openprovider publishes no limit for
   * this. Its limits count identical calls and failed logins over minutes.
   */
  maxConcurrent?: number;
}

export interface OpenproviderClient {
  checkDomain(token: string, args: CheckDomainArgs): Promise<CheckDomainResult>;
  listDomains(token: string, args: ListDomainsArgs): Promise<unknown>;
  getDomain(token: string, args: GetDomainArgs): Promise<unknown>;
  listContacts(token: string, args: ListContactsArgs): Promise<unknown>;
  getContact(token: string, id: number): Promise<unknown>;
  registerDomain(
    token: string,
    args: RegisterDomainArgs,
    idempotencyKey?: string,
  ): Promise<unknown>;
  updateDomain(
    token: string,
    id: number,
    args: UpdateDomainArgs,
    idempotencyKey?: string,
  ): Promise<unknown>;
  createContact(token: string, args: CreateContactArgs, idempotencyKey?: string): Promise<unknown>;
  updateContact(
    token: string,
    id: number,
    args: UpdateContactArgs,
    idempotencyKey?: string,
  ): Promise<unknown>;
  deleteContact(token: string, id: number, idempotencyKey?: string): Promise<unknown>;
  suggestDomain(token: string, args: SuggestDomainArgs): Promise<unknown>;
  getDomainAuthcode(token: string, args: GetAuthcodeArgs): Promise<unknown>;
  resetDomainAuthcode(token: string, args: ResetAuthcodeArgs): Promise<unknown>;
  approveDomainTransfer(token: string, args: ApproveTransferArgs): Promise<unknown>;
  sendFoa1DomainTransfer(token: string, id: number): Promise<unknown>;
  deleteDomain(token: string, args: DeleteDomainArgs): Promise<unknown>;
  restartDomainOperation(token: string, args: RestartDomainOperationArgs): Promise<unknown>;
  renewDomain(token: string, args: RenewDomainArgs): Promise<unknown>;
  transferDomain(token: string, args: TransferDomainArgs): Promise<unknown>;
  tradeDomain(token: string, args: TradeDomainArgs): Promise<unknown>;
  restoreDomain(token: string, args: RestoreDomainArgs): Promise<unknown>;
  // DNS methods
  listDnsZones(token: string, args: ListDnsZonesArgs): Promise<unknown>;
  getDnsZone(token: string, args: GetDnsZoneArgs): Promise<unknown>;
  listDnsZoneRecords(token: string, args: ListDnsZoneRecordsArgs): Promise<unknown>;
  listNameservers(token: string, args: ListNameserversArgs): Promise<unknown>;
  getNameserver(token: string, name: string): Promise<unknown>;
  listNsGroups(token: string, args: ListNsGroupsArgs): Promise<unknown>;
  getNsGroup(token: string, nsGroup: string): Promise<unknown>;
  listDnsTemplates(token: string, args: ListDnsTemplatesArgs): Promise<unknown>;
  getDnsTemplate(token: string, id: number): Promise<unknown>;
  createDnsZone(token: string, args: CreateDnsZoneArgs): Promise<unknown>;
  updateDnsZone(token: string, args: UpdateDnsZoneArgs): Promise<unknown>;
  createNameserver(token: string, args: CreateNameserverArgs): Promise<unknown>;
  updateNameserver(token: string, args: UpdateNameserverArgs): Promise<unknown>;
  createNsGroup(token: string, args: CreateNsGroupArgs): Promise<unknown>;
  updateNsGroup(token: string, args: UpdateNsGroupArgs): Promise<unknown>;
  createDnsTemplate(token: string, args: CreateDnsTemplateArgs): Promise<unknown>;
  createDomainToken(token: string, args: CreateDomainTokenArgs): Promise<unknown>;
  deleteDnsZone(token: string, args: DeleteDnsZoneArgs): Promise<unknown>;
  deleteNameserver(token: string, name: string): Promise<unknown>;
  deleteNsGroup(token: string, nsGroup: string): Promise<unknown>;
  deleteDnsTemplate(token: string, id: number): Promise<unknown>;
  // Catalog + tag methods
  listTlds(token: string, args: ListTldsArgs): Promise<unknown>;
  getTld(token: string, args: GetTldArgs): Promise<unknown>;
  getDomainPrice(token: string, args: GetDomainPriceArgs): Promise<unknown>;
  getAccountBalance(token: string): Promise<{ balance: number; reserved_balance: number }>;
  listTags(token: string): Promise<unknown>;
  createTag(token: string, args: CreateTagArgs): Promise<unknown>;
  deleteTag(token: string, args: DeleteTagArgs): Promise<unknown>;
  // SSL methods
  listSslProducts(token: string, args: ListSslProductsArgs): Promise<unknown>;
  getSslProduct(token: string, id: number): Promise<unknown>;
  listSslOrders(token: string, args: ListSslOrdersArgs): Promise<unknown>;
  getSslOrder(token: string, id: number): Promise<unknown>;
  getSslApproverEmails(token: string, args: GetSslApproverEmailsArgs): Promise<unknown>;
  createSslOrder(token: string, args: CreateSslOrderArgs): Promise<unknown>;
  renewSslOrder(token: string, args: RenewSslOrderArgs): Promise<unknown>;
  reissueSslOrder(token: string, args: ReissueSslOrderArgs): Promise<unknown>;
  cancelSslOrder(token: string, args: CancelSslOrderArgs): Promise<unknown>;
  updateSslOrder(token: string, args: UpdateSslOrderArgs): Promise<unknown>;
  updateSslApproverEmail(token: string, args: UpdateSslApproverEmailArgs): Promise<unknown>;
  resendSslApproverEmail(token: string, args: ResendSslApproverEmailArgs): Promise<unknown>;
  createCsr(token: string, args: CreateCsrArgs): Promise<unknown>;
  decodeCsr(token: string, args: DecodeCsrArgs): Promise<unknown>;
  createSslOtpToken(token: string, args: CreateSslOtpTokenArgs): Promise<unknown>;
  // Customer methods
  listCustomers(token: string, args: ListCustomersArgs): Promise<unknown>;
  getCustomer(token: string, handle: string): Promise<unknown>;
  createCustomer(token: string, args: CreateCustomerArgs): Promise<unknown>;
  updateCustomer(token: string, args: UpdateCustomerArgs): Promise<unknown>;
  deleteCustomer(token: string, handle: string): Promise<unknown>;
  // Email template methods
  listEmailTemplates(token: string, args: ListEmailTemplatesArgs): Promise<unknown>;
  createEmailTemplate(token: string, args: CreateEmailTemplateArgs): Promise<unknown>;
  updateEmailTemplate(token: string, args: UpdateEmailTemplateArgs): Promise<unknown>;
  deleteEmailTemplate(token: string, id: number): Promise<unknown>;
  // Email verification methods
  listEmailVerificationDomains(
    token: string,
    args: ListEmailVerificationDomainsArgs,
  ): Promise<unknown>;
  startEmailVerification(token: string, args: StartEmailVerificationArgs): Promise<unknown>;
  restartEmailVerification(token: string, args: RestartEmailVerificationArgs): Promise<unknown>;
  // EasyDmarc methods
  getDmarc(token: string, args: GetDmarcArgs): Promise<unknown>;
  listDmarcSubscriptions(token: string, args: ListDmarcArgs): Promise<unknown>;
  createDmarc(token: string, args: CreateDmarcArgs): Promise<unknown>;
  retryDmarc(token: string, args: RetryDmarcArgs): Promise<unknown>;
  dmarcSsoLogin(token: string, args: DmarcSsoLoginArgs): Promise<unknown>;
  deleteDmarc(token: string, id: number): Promise<unknown>;
  // SpamExperts methods
  getSpamExpertsDomain(token: string, args: SpamExpertsDomainArg): Promise<unknown>;
  spamExpertsLoginUrl(token: string, args: SpamExpertsLoginUrlArgs): Promise<unknown>;
  createSpamExpertsDomain(token: string, args: CreateSpamExpertsDomainArgs): Promise<unknown>;
  updateSpamExpertsDomain(token: string, args: UpdateSpamExpertsDomainArgs): Promise<unknown>;
  deleteSpamExpertsDomain(token: string, args: SpamExpertsDomainArg): Promise<unknown>;
  // License methods
  listLicensePrices(token: string, args: ListLicensesArgs): Promise<unknown>;
  listLicenseItems(token: string, args: ListLicenseItemsArgs): Promise<unknown>;
  listPleskLicenses(token: string, args: ListPleskLicensesArgs): Promise<unknown>;
  getPleskLicense(token: string, keyId: number): Promise<unknown>;
  getPleskKey(token: string, keyId: number): Promise<unknown>;
  createPleskLicense(token: string, args: CreatePleskLicenseArgs): Promise<unknown>;
  updatePleskLicense(token: string, args: UpdatePleskLicenseArgs): Promise<unknown>;
  resetPleskHwid(token: string, args: ResetPleskHwidArgs): Promise<unknown>;
  deletePleskLicense(token: string, keyId: number): Promise<unknown>;
}

/** Openprovider switches the older /v1beta off on 30 June 2027. The two are otherwise the same. */
export const DEFAULT_BASE_URL = 'https://api.openprovider.eu/v1';
const DEFAULT_RETRY_BACKOFF_MS = [250, 1000, 4000];
/** Longest Retry-After worth waiting out inside one tool call. */
const MAX_RATE_LIMIT_WAIT_MS = 30_000;
const MAX_RATE_LIMIT_RETRIES = 2;
/** Openprovider's "Authentication/Authorization Failed", also sent for an expired token. */
const TOKEN_REJECTED_CODE = 196;
/** Non-zero codes that come with a success: 20001, "Verification email in progress". */
const INFORMATIONAL_CODES = new Set([20001]);
/** Connection failures that happen before anything is sent, so a write cannot have been applied. */
const NOT_SENT = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

/**
 * POST endpoints that only compute an answer. Every other non-GET request can
 * buy, change or delete something, so it is never sent twice: Openprovider can
 * answer 5xx after it has already registered the domain or placed the order.
 */
const SAFE_POST_PATHS = new Set(['/domains/check', '/domains/suggest-name', '/ssl/csr/decode']);

/**
 * A name inside a URL path. Empty or '..' would leave the endpoint the call is meant
 * for, and a decoded slash would add to it. Zone names can hold a slash (reverse DNS).
 */
function pathSegment(name: string, mayHoldSlash = false): string {
  if (/^\.{0,2}$/.test(name) || (mayHoldSlash ? /\\/ : /[/\\]/).test(name)) {
    throw new OpenproviderClientError(`${JSON.stringify(name)} is not a valid name.`, 400);
  }
  return encodeURIComponent(name);
}

/** Registries define these fields, and many of them identify a person. */
function withoutRegistryFields(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || !('additional_data' in body)) return body;
  return { ...body, additional_data: REDACTED };
}

function isSafeToRepeat(method: string, path: string): boolean {
  // With a sending_type Openprovider texts, emails or posts the code to the owner.
  if (/\/authcode\?.*\bsending_type=/.test(path)) return false;
  return method === 'GET' || (method === 'POST' && SAFE_POST_PATHS.has(path));
}

/** Retry-After is either seconds or an HTTP date. Returns ms, or undefined when unusable. */
export function parseRetryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header?.trim()) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

/** Left out of list results. The matching get tool still returns them. */
const CERTIFICATE_TEXT = ['csr', 'certificate', 'intermediate_certificate', 'root_certificate'];
const ACTIVATION_CODE = ['activation_code'];
/** Never returned: spam_experts_login_url gives access without a password. */
const SPAM_FILTER_PASSWORDS = ['smtp_password', 'user_password'];

/** Waits, but no longer than the caller does. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
}

/** The system error code behind a failed fetch, such as ENOTFOUND or CERT_HAS_EXPIRED. */
export function networkErrorCode(err: unknown): string | undefined {
  const cause = err instanceof Error ? (err.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === 'string' ? cause.code : undefined;
}

/** Openprovider's payload. Its warnings go to the caller next to the result, not into it. */
function unwrap(body: unknown): unknown {
  const envelope = body as { data?: unknown; warnings?: unknown };
  if (Array.isArray(envelope.warnings)) {
    const notes = callContext.getStore()?.notes;
    for (const w of envelope.warnings as { code?: unknown; desc?: unknown; data?: unknown }[]) {
      const text = [w?.desc, w?.data].filter(Boolean).map(String).join(': ');
      if (text) notes?.push(`${text}${w.code ? ` (Openprovider ${String(w.code)})` : ''}`);
    }
  }
  return envelope.data ?? body;
}

/** One spelling per domain: münchen.de and xn--mnchen-3ya.de are the same. */
function asciiName(domain: string): string {
  return domainToASCII(domain) || domain.toLowerCase();
}

/** Record names are relative to the zone, but listings show them in full. Accept both. */
function relativeRecordNames<R extends { name?: string | undefined }>(
  zone: string,
  records: R[] | undefined,
): R[] | undefined {
  return records?.map((r) => {
    if (!r.name) return r;
    const labels = r.name.replace(/\.$/, '').split('.');
    const host = labels.slice(0, -zone.split('.').length);
    const parent = labels.slice(host.length).join('.');
    return asciiName(parent) === asciiName(zone) ? { ...r, name: host.join('.') } : r;
  });
}

export function createOpenproviderClient(
  config: OpenproviderClientConfig = {},
): OpenproviderClient {
  const baseUrl = config.baseUrl ?? DEFAULT_BASE_URL;
  const fetcher = config.fetchImpl ?? fetch;
  const log = config.logger;
  const requestTimeoutMs = config.requestTimeoutMs ?? 60_000;
  const slowWriteTimeoutMs = config.slowWriteTimeoutMs ?? 110_000;
  const retryBackoffMs = config.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;

  const maxConcurrent = config.maxConcurrent ?? 50;
  const waiting: (() => void)[] = [];
  let active = 0;

  /** Runs the request when fewer than maxConcurrent others are in flight. */
  async function inTurn<T>(run: () => Promise<T>): Promise<T> {
    if (active < maxConcurrent) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await run();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  async function request(
    method: string,
    path: string,
    token: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
    timeoutMs: number = requestTimeoutMs,
    /** False for bodies with someone's name, address, phone, email or account name. */
    logBody = true,
  ): Promise<unknown> {
    const safeToRepeat = isSafeToRepeat(method, path);
    // A search can carry someone's name or email address, so logs get the path alone.
    const loggedPath = path.split('?')[0] ?? path;
    let bearer = token;
    let tokenRefreshed = false;
    let rateLimitRetries = 0;
    // A failed write may still have gone through, and the caller must know that
    // before trying again.
    const outcomeNote = safeToRepeat
      ? ''
      : ' The change may or may not have been applied. Check the current state before retrying.';
    /** What the caller is told: a change without a clear answer is never reported as refused. */
    const verdict = (info: UpstreamErrorInfo): [message: string, code: string] =>
      !safeToRepeat && (!info.terminal || info.undecided)
        ? [info.message + outcomeNote, 'outcome_unknown']
        : [info.message, info.code];
    const cancelled = callContext.getStore()?.signal;
    const firstSentAt = Date.now();
    const attempt = async (n: number): Promise<unknown> => {
      // Every way to get here means Openprovider has not acted on the request yet.
      if (cancelled?.aborted) {
        throw new OpenproviderUnavailableError('The call was cancelled.', 'cancelled');
      }
      const ctrl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, timeoutMs);
      // A cancelled read stops at once. A write that is already on its way is
      // left to finish: cutting it off would only hide what happened to it.
      const cutOff = () => ctrl.abort();
      if (safeToRepeat) cancelled?.addEventListener('abort', cutOff, { once: true });
      const startedAt = Date.now();
      // Redacted view of the outgoing body for logging.  redactSensitive strips
      // keys like `password`, `client_secret`, `contact.password` (see
      // src/observability/redact.ts).  GET requests have no body.
      const requestBody =
        body !== undefined && logBody ? withoutRegistryFields(redactSensitive(body)) : undefined;
      // Pre-flight log so the exact request being sent is visible *before* the
      // response — useful when the call hangs / times out and there is no
      // post-response log to look at.
      log?.info(
        {
          event: 'op_request_sending',
          method,
          baseUrl,
          path: loggedPath,
          url: `${baseUrl}${loggedPath}`,
          requestBody,
        },
        'openprovider request',
      );
      try {
        const res = await fetcher(`${baseUrl}${path}`, {
          method,
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${bearer}`,
            // No custom User-Agent: Openprovider's API rejects the literal
            // string "openprovider-mcp/0.2.0-phase2" with code 10005 (verified
            // by sending the same authenticated request with vs without this
            // header from the same source IP).  Let undici send its default.
            ...(extraHeaders ?? {}),
          },
          body: body === undefined ? null : JSON.stringify(body),
          signal: ctrl.signal,
        });
        const durationMs = Date.now() - startedAt;
        if (res.status >= 500) {
          // Read the body up-front. OP sometimes returns 500 with a business
          // error envelope (`{"code":196}` invalid credentials, `{"code":309}`
          // registrant contract not signed) rather than a 401/4xx. Those are
          // deterministic — retrying can't help — so we fail fast on them and
          // surface an actionable code/message instead of a bare upstream_error.
          const text = await res.text().catch(() => '');
          const { opCode, opDesc } = opEnvelope(text);
          if (opCode === TOKEN_REJECTED_CODE && (await renewBearer())) return attempt(n);
          const info = mapOpenproviderError(res.status, opCode, opDesc, text);
          const backoff = retryBackoffMs[n];
          const timeLeft = Date.now() - firstSentAt < requestTimeoutMs;
          if (!info.terminal && safeToRepeat && backoff !== undefined && timeLeft) {
            log?.warn(
              {
                event: 'op_request_retry',
                method,
                baseUrl,
                path: loggedPath,
                requestBody,
                status: res.status,
                opCode,
                attempt: n + 1,
                backoffMs: backoff,
                durationMs,
              },
              'openprovider 5xx — retrying',
            );
            await pause(backoff, cancelled);
            return attempt(n + 1);
          }
          log?.error(
            {
              event: 'op_request_failed',
              method,
              baseUrl,
              path: loggedPath,
              url: `${baseUrl}${loggedPath}`,
              requestBody,
              status: res.status,
              opCode,
              opDesc,
              terminal: info.terminal,
              attempt: n + 1,
              durationMs,
            },
            info.terminal
              ? 'openprovider 5xx business error'
              : 'openprovider 5xx exhausted retries',
          );
          throw new OpenproviderUnavailableError(...verdict(info), opCode);
        }
        if (res.status === 429) {
          const { opCode, opDesc } = opEnvelope(await res.text().catch(() => ''));
          const info = mapOpenproviderError(429, opCode, opDesc, '');
          // Codes 50 and 4007 block for minutes, and calling again extends the block.
          const blocked = Boolean(opCode) && info.code === 'rate_limited';
          const retryAfter = parseRetryAfterMs(res.headers.get('retry-after'));
          const wait = retryAfter ?? 1000;
          if (
            !blocked &&
            rateLimitRetries < MAX_RATE_LIMIT_RETRIES &&
            wait <= MAX_RATE_LIMIT_WAIT_MS
          ) {
            rateLimitRetries++;
            log?.warn(
              {
                event: 'op_request_rate_limited',
                method,
                baseUrl,
                path: loggedPath,
                requestBody,
                attempt: rateLimitRetries,
                retryAfterMs: wait,
                durationMs,
              },
              'openprovider 429 — retrying',
            );
            await pause(wait, cancelled);
            return attempt(n);
          }
          log?.error(
            {
              event: 'op_request_failed',
              method,
              baseUrl,
              path: loggedPath,
              url: `${baseUrl}${loggedPath}`,
              requestBody,
              status: 429,
              durationMs,
            },
            'openprovider 429 exhausted retries',
          );
          throw new OpenproviderRateLimitError(
            blocked || retryAfter === undefined
              ? `${info.message} The request was not processed.`
              : `Openprovider is rate limiting this account. The request was not processed. Try again in ${Math.max(1, Math.ceil(retryAfter / 1000))} seconds.`,
            retryAfter,
          );
        }
        if (res.status === 401) {
          const { opCode, opDesc } = opEnvelope(await res.text().catch(() => ''));
          if (await renewBearer()) return attempt(n);
          log?.error(
            {
              event: 'op_request_failed',
              method,
              baseUrl,
              path: loggedPath,
              url: `${baseUrl}${loggedPath}`,
              requestBody,
              status: 401,
              durationMs,
            },
            'openprovider 401',
          );
          throw new OpenproviderAuthError(
            opCode && opCode !== TOKEN_REJECTED_CODE
              ? mapOpenproviderError(401, opCode, opDesc, '').message
              : 'Openprovider rejected the session (HTTP 401). Check that this API user is active and allowed to use the API.',
          );
        }
        if (res.status >= 400) {
          const text = await res.text();
          const { opCode, opDesc } = opEnvelope(text);
          const info = mapOpenproviderError(res.status, opCode, opDesc, text);
          log?.warn(
            {
              event: 'op_request_failed',
              method,
              baseUrl,
              path: loggedPath,
              url: `${baseUrl}${loggedPath}`,
              requestBody,
              status: res.status,
              opCode,
              opDesc,
              durationMs,
            },
            'openprovider 4xx',
          );
          const [message, code] = verdict(info.terminal ? info : { ...info, terminal: true });
          throw new OpenproviderClientError(message, res.status, code, opCode);
        }
        log?.info(
          {
            event: 'op_request_ok',
            method,
            baseUrl,
            path: loggedPath,
            requestBody,
            status: res.status,
            durationMs,
          },
          'openprovider ok',
        );
        // Deletes can answer with an empty body, which is a success.
        const text = await res.text();
        if (!text.trim()) return {};
        let payload: unknown;
        try {
          payload = JSON.parse(text);
        } catch {
          payload = undefined;
        }
        if (payload === null || typeof payload !== 'object') {
          throw new OpenproviderUnavailableError(
            `Openprovider answered ${method} ${loggedPath} with something other than JSON.${outcomeNote}`,
            safeToRepeat ? 'upstream_error' : 'outcome_unknown',
          );
        }
        // Openprovider can refuse a request inside an HTTP 200: a non-zero
        // envelope code is a failure, never a result.
        const { opCode, opDesc } = opEnvelope(text);
        if (opCode !== undefined && INFORMATIONAL_CODES.has(opCode)) {
          if (opDesc) callContext.getStore()?.notes.push(`${opDesc} (Openprovider ${opCode})`);
        } else if (typeof opCode === 'number' && opCode !== 0) {
          if (opCode === TOKEN_REJECTED_CODE && (await renewBearer())) return attempt(n);
          const info = mapOpenproviderError(res.status, opCode, opDesc, text);
          const [message, code] = verdict(info);
          throw new OpenproviderClientError(message, res.status, code, opCode);
        }
        return payload;
      } catch (err) {
        // Typed upstream errors (4xx/5xx/429/401) are intentional — pass through.
        if (
          err instanceof OpenproviderClientError ||
          err instanceof OpenproviderRateLimitError ||
          err instanceof OpenproviderAuthError ||
          err instanceof OpenproviderUnavailableError
        ) {
          throw err;
        }
        // Otherwise this is a transport-level failure: our abort (timeout) or a
        // connection error (e.g. undici "terminated" on a stale keep-alive
        // socket). Surface a descriptive message instead of a bare, message-less
        // error that the caller can only report as "upstream_error".
        if (!timedOut && safeToRepeat && cancelled?.aborted) {
          throw new OpenproviderUnavailableError('The call was cancelled.', 'cancelled');
        }
        const errno = networkErrorCode(err);
        const detail = [err instanceof Error ? err.message : String(err), errno]
          .filter(Boolean)
          .join(', ');
        const notSent = errno !== undefined && NOT_SENT.has(errno);
        log?.error(
          {
            event: 'op_request_network_error',
            method,
            baseUrl,
            path: loggedPath,
            url: `${baseUrl}${loggedPath}`,
            aborted: timedOut,
            durationMs: Date.now() - startedAt,
            err: detail,
          },
          'openprovider network error',
        );
        throw new OpenproviderUnavailableError(
          timedOut
            ? `openprovider request timed out after ${timeoutMs}ms (${method} ${loggedPath}).${outcomeNote}`
            : `openprovider connection error (${method} ${loggedPath}): ${detail}.${notSent ? '' : outcomeNote}`,
          safeToRepeat || notSent ? 'openprovider_unreachable' : 'outcome_unknown',
        );
      } finally {
        clearTimeout(timer);
        cancelled?.removeEventListener('abort', cutOff);
      }
    };
    /** Swaps in a fresh token once per request. False when there is nothing left to try. */
    const renewBearer = async (): Promise<boolean> => {
      if (tokenRefreshed || !config.refreshToken) return false;
      tokenRefreshed = true;
      bearer = await config.refreshToken(bearer);
      return true;
    };
    return inTurn(() => attempt(0));
  }

  /** Query string. Arrays repeat the key and nested objects become dotted keys (domain.name). */
  function toQuery(params: Record<string, unknown>): string {
    const sp = new URLSearchParams();
    const add = (key: string, value: unknown): void => {
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) for (const v of value) add(key, v);
      else if (typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) add(key ? `${key}.${k}` : k, v);
      } else sp.append(key, String(value));
    };
    add('', params);
    const s = sp.toString();
    return s ? `?${s}` : '';
  }

  /** Stops a billable or destructive call whose id belongs to another domain than the user named. */
  async function assertDomainId(
    token: string,
    id: number,
    wanted: { name: string; extension: string } | undefined,
  ): Promise<void> {
    if (!wanted) return;
    const found = unwrap(await request('GET', `/domains/${id}`, token)) as {
      domain?: { name?: string; extension?: string };
    };
    const actual = `${found.domain?.name}.${found.domain?.extension}`;
    const expected = `${wanted.name}.${wanted.extension}`;
    if (asciiName(actual) !== asciiName(expected)) {
      throw new OpenproviderClientError(
        `Nothing was changed: id ${id} is ${actual}, not ${expected}. Look up the id with list_domains and full_name.`,
        409,
        'domain_mismatch',
      );
    }
  }

  return {
    async listDomains(token, args) {
      const a = ListDomainsArgs.parse(args);
      const body = await request('GET', `/domains${toQuery(a)}`, token);
      // Strip transfer codes from the bulk read (pentest CRITICAL-02); use
      // get_domain_authcode for deliberate per-domain retrieval.
      return stripDomainSecrets(unwrap(body));
    },
    async getDomain(token, args) {
      const { id, ...query } = GetDomainArgs.parse(args);
      const body = await request('GET', `/domains/${id}${toQuery(query)}`, token);
      return stripDomainSecrets(unwrap(body));
    },
    async listContacts(token, args) {
      const a = ListContactsArgs.parse(args);
      const body = await request('GET', `/contacts${toQuery(a)}`, token);
      return unwrap(body);
    },
    async getContact(token, id) {
      const body = await request('GET', `/contacts/${id}`, token);
      return unwrap(body);
    },
    async registerDomain(token, args, idempotencyKey) {
      const parsed = RegisterDomainArgs.parse(args);
      const headers = idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined;
      const body = await request('POST', '/domains', token, parsed, headers, slowWriteTimeoutMs);
      return stripDomainSecrets(unwrap(body));
    },
    async updateDomain(token, id, args, idempotencyKey) {
      const parsed = UpdateDomainArgs.parse(args);
      const headers = idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined;
      // `id` is in the path; send only the remaining fields as body.
      const bodyArgs = Object.fromEntries(Object.entries(parsed).filter(([k]) => k !== 'id'));
      const body = await request('PUT', `/domains/${id}`, token, bodyArgs, headers);
      return stripDomainSecrets(unwrap(body));
    },
    async createContact(token, args, idempotencyKey) {
      const parsed = CreateContactArgs.parse(args);
      const headers = idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined;
      const body = await request('POST', '/contacts', token, parsed, headers, undefined, false);
      return unwrap(body);
    },
    async updateContact(token, id, args, idempotencyKey) {
      const parsed = UpdateContactArgs.parse(args);
      const headers = idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined;
      // `id` is in the path; send only the remaining fields as body.
      const bodyArgs = Object.fromEntries(Object.entries(parsed).filter(([k]) => k !== 'id'));
      const body = await request('PUT', `/contacts/${id}`, token, bodyArgs, headers, undefined, false);
      return unwrap(body);
    },
    async deleteContact(token, id, idempotencyKey) {
      const headers = idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : undefined;
      const body = await request('DELETE', `/contacts/${id}`, token, undefined, headers);
      return unwrap(body);
    },
    async suggestDomain(token, args) {
      const parsed = SuggestDomainArgs.parse(args);
      const body = await request('POST', '/domains/suggest-name', token, parsed);
      return unwrap(body);
    },
    async getDomainAuthcode(token, args) {
      const { id, ...query } = GetAuthcodeArgs.parse(args);
      return unwrap(await request('GET', `/domains/${id}/authcode${toQuery(query)}`, token));
    },
    async resetDomainAuthcode(token, args) {
      const parsed = ResetAuthcodeArgs.parse(args);
      await assertDomainId(token, parsed.id, parsed.domain);
      const body = await request('POST', `/domains/${parsed.id}/authcode/reset`, token, parsed);
      return unwrap(body);
    },
    async approveDomainTransfer(token, args) {
      const parsed = ApproveTransferArgs.parse(args);
      await assertDomainId(token, parsed.id, parsed.domain);
      const body = await request('POST', `/domains/${parsed.id}/transfer/approve`, token, parsed);
      return stripDomainSecrets(unwrap(body));
    },
    async sendFoa1DomainTransfer(token, id) {
      const body = await request('POST', `/domains/${id}/transfer/send-foa1`, token, { id });
      return stripDomainSecrets(unwrap(body));
    },
    async deleteDomain(token, args) {
      const { id, domain } = DeleteDomainArgs.parse(args);
      await assertDomainId(token, id, domain);
      return stripDomainSecrets(unwrap(await request('DELETE', `/domains/${id}`, token)));
    },
    async restartDomainOperation(token, args) {
      const parsed = RestartDomainOperationArgs.parse(args);
      await assertDomainId(token, parsed.id, parsed.domain);
      const body = await request(
        'POST',
        `/domains/${parsed.id}/last-operation/restart`,
        token,
        parsed,
      );
      return stripDomainSecrets(unwrap(body));
    },
    async renewDomain(token, args) {
      const parsed = RenewDomainArgs.parse(args);
      await assertDomainId(token, parsed.id, parsed.domain);
      const body = await request(
        'POST',
        `/domains/${parsed.id}/renew`,
        token,
        parsed,
        undefined,
        slowWriteTimeoutMs,
      );
      return stripDomainSecrets(unwrap(body));
    },
    async transferDomain(token, args) {
      const parsed = TransferDomainArgs.parse(args);
      const body = await request(
        'POST',
        '/domains/transfer',
        token,
        parsed,
        undefined,
        slowWriteTimeoutMs,
      );
      return stripDomainSecrets(unwrap(body));
    },
    async tradeDomain(token, args) {
      const parsed = TradeDomainArgs.parse(args);
      const body = await request(
        'POST',
        '/domains/trade',
        token,
        parsed,
        undefined,
        slowWriteTimeoutMs,
      );
      return stripDomainSecrets(unwrap(body));
    },
    async restoreDomain(token, args) {
      const parsed = RestoreDomainArgs.parse(args);
      try {
        await assertDomainId(token, parsed.id, parsed.domain);
      } catch (err) {
        // A deleted domain may no longer be readable by its id. Openprovider then decides.
        if (!isRefusal(err) || err.code === 'domain_mismatch') throw err;
      }
      const body = await request(
        'POST',
        `/domains/${parsed.id}/restore`,
        token,
        parsed,
        undefined,
        slowWriteTimeoutMs,
      );
      return stripDomainSecrets(unwrap(body));
    },
    // DNS reads
    async listDnsZones(token, args) {
      const query = toQuery(ListDnsZonesArgs.parse(args));
      return unwrap(await request('GET', `/dns/zones${query}`, token));
    },
    async getDnsZone(token, args) {
      const { name, ...query } = GetDnsZoneArgs.parse(args);
      const path = `/dns/zones/${pathSegment(name, true)}${toQuery(query)}`;
      return unwrap(await request('GET', path, token));
    },
    async listDnsZoneRecords(token, args) {
      const { name, ...query } = ListDnsZoneRecordsArgs.parse(args);
      const path = `/dns/zones/${pathSegment(name, true)}/records${toQuery(query)}`;
      return unwrap(await request('GET', path, token));
    },
    async listNameservers(token, args) {
      const query = toQuery(ListNameserversArgs.parse(args));
      return unwrap(await request('GET', `/dns/nameservers${query}`, token));
    },
    async getNameserver(token, name) {
      const b = await request('GET', `/dns/nameservers/${pathSegment(name)}`, token);
      return unwrap(b);
    },
    async listNsGroups(token, args) {
      const query = toQuery(ListNsGroupsArgs.parse(args));
      return unwrap(await request('GET', `/dns/nameservers/groups${query}`, token));
    },
    async getNsGroup(token, nsGroup) {
      const b = await request(
        'GET',
        `/dns/nameservers/groups/${pathSegment(nsGroup)}`,
        token,
      );
      return unwrap(b);
    },
    async listDnsTemplates(token, args) {
      const query = toQuery(ListDnsTemplatesArgs.parse(args));
      return unwrap(await request('GET', `/dns/templates${query}`, token));
    },
    async getDnsTemplate(token, id) {
      const b = await request('GET', `/dns/templates/${id}`, token);
      return unwrap(b);
    },
    // DNS writes
    async createDnsZone(token, args) {
      const parsed = CreateDnsZoneArgs.parse(args);
      const zone = `${parsed.domain.name}.${parsed.domain.extension}`;
      const b = await request('POST', '/dns/zones', token, {
        ...parsed,
        // Here the API takes a word, on updates a boolean.
        is_spamexperts_enabled:
          parsed.is_spamexperts_enabled === undefined
            ? undefined
            : parsed.is_spamexperts_enabled
              ? 'on'
              : 'off',
        records: relativeRecordNames(zone, parsed.records),
      });
      return unwrap(b);
    },
    async updateDnsZone(token, args) {
      const parsed = UpdateDnsZoneArgs.parse(args);
      const name = `${parsed.domain.name}.${parsed.domain.extension}`;
      const records = parsed.records && {
        add: relativeRecordNames(name, parsed.records.add),
        remove: relativeRecordNames(name, parsed.records.remove),
        update: parsed.records.update?.map((u) => ({
          original_record: relativeRecordNames(name, [u.original_record])?.[0],
          record: relativeRecordNames(name, [u.record])?.[0],
        })),
      };
      const b = await request('PUT', `/dns/zones/${pathSegment(name, true)}`, token, {
        ...parsed,
        records,
      });
      return unwrap(b);
    },
    async createNameserver(token, args) {
      const parsed = CreateNameserverArgs.parse(args);
      const b = await request('POST', '/dns/nameservers', token, parsed);
      return unwrap(b);
    },
    async updateNameserver(token, args) {
      const parsed = UpdateNameserverArgs.parse(args);
      const b = await request(
        'PUT',
        `/dns/nameservers/${pathSegment(parsed.name)}`,
        token,
        parsed,
      );
      return unwrap(b);
    },
    async createNsGroup(token, args) {
      const parsed = CreateNsGroupArgs.parse(args);
      const b = await request('POST', '/dns/nameservers/groups', token, parsed);
      return unwrap(b);
    },
    async updateNsGroup(token, args) {
      const parsed = UpdateNsGroupArgs.parse(args);
      const b = await request(
        'PUT',
        `/dns/nameservers/groups/${pathSegment(parsed.ns_group)}`,
        token,
        parsed,
      );
      return unwrap(b);
    },
    async createDnsTemplate(token, args) {
      const parsed = CreateDnsTemplateArgs.parse(args);
      const b = await request('POST', '/dns/templates', token, parsed);
      return unwrap(b);
    },
    async createDomainToken(token, args) {
      const parsed = CreateDomainTokenArgs.parse(args);
      const b = await request('POST', '/dns/domain-token', token, parsed);
      return unwrap(b);
    },
    // DNS deletes
    async deleteDnsZone(token, args) {
      const { name, ...query } = DeleteDnsZoneArgs.parse(args);
      const path = `/dns/zones/${pathSegment(name, true)}${toQuery(query)}`;
      return unwrap(await request('DELETE', path, token));
    },
    async deleteNameserver(token, name) {
      const b = await request('DELETE', `/dns/nameservers/${pathSegment(name)}`, token);
      return unwrap(b);
    },
    async deleteNsGroup(token, nsGroup) {
      const b = await request(
        'DELETE',
        `/dns/nameservers/groups/${pathSegment(nsGroup)}`,
        token,
      );
      return unwrap(b);
    },
    async deleteDnsTemplate(token, id) {
      const b = await request('DELETE', `/dns/templates/${id}`, token);
      return unwrap(b);
    },
    // Catalog + tag methods
    async listTlds(token, args) {
      const query = toQuery(ListTldsArgs.parse(args));
      return unwrap(await request('GET', `/tlds${query}`, token));
    },
    async getTld(token, args) {
      const { name, ...query } = GetTldArgs.parse(args);
      const path = `/tlds/${pathSegment(name.replace(/^\./, ''))}${toQuery(query)}`;
      return unwrap(await request('GET', path, token));
    },
    async getDomainPrice(token, args) {
      const query = toQuery(GetDomainPriceArgs.parse(args));
      return unwrap(await request('GET', `/domains/prices${query}`, token));
    },
    async getAccountBalance(token) {
      const account = unwrap(await request('GET', '/resellers', token)) as Record<
        string,
        unknown
      > | null;
      // The rest of the record holds the owner's personal details, so only the amounts go on.
      const { balance, reserved_balance } = account ?? {};
      // A number too large for JSON.parse becomes Infinity, which the caller would see as null.
      const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
      if (!isAmount(balance) || !isAmount(reserved_balance)) {
        throw new OpenproviderUnavailableError(
          'Openprovider answered without the account balance.',
          'upstream_error',
        );
      }
      return { balance, reserved_balance };
    },
    async listTags(token) {
      const b = await request('GET', '/tags', token);
      return unwrap(b);
    },
    async createTag(token, args) {
      const parsed = CreateTagArgs.parse(args);
      const b = await request('POST', '/tags', token, parsed);
      return unwrap(b);
    },
    async deleteTag(token, args) {
      const parsed = DeleteTagArgs.parse(args);
      const params = new URLSearchParams({ key: parsed.key, value: parsed.value });
      const b = await request('DELETE', `/tags?${params.toString()}`, token);
      return unwrap(b);
    },
    // SSL reads
    async listSslProducts(token, args) {
      // Without with_price Openprovider leaves out the per-period prices[], and
      // an order cannot be priced or given a valid period.
      const query = toQuery({ with_price: true, ...ListSslProductsArgs.parse(args) });
      return unwrap(await request('GET', `/ssl/products${query}`, token));
    },
    async getSslProduct(token, id) {
      const b = await request('GET', `/ssl/products/${id}`, token);
      return unwrap(b);
    },
    async listSslOrders(token, args) {
      const query = toQuery(ListSslOrdersArgs.parse(args));
      return omitKeys(unwrap(await request('GET', `/ssl/orders${query}`, token)), CERTIFICATE_TEXT);
    },
    async getSslOrder(token, id) {
      const b = await request('GET', `/ssl/orders/${id}`, token);
      return unwrap(b);
    },
    async getSslApproverEmails(token, args) {
      const parsed = GetSslApproverEmailsArgs.parse(args);
      const b = await request('GET', `/ssl/approver-emails${toQuery(parsed)}`, token);
      return unwrap(b);
    },
    // SSL writes
    async createSslOrder(token, args) {
      const parsed = CreateSslOrderArgs.parse(args);
      const b = await request('POST', '/ssl/orders', token, parsed, undefined, slowWriteTimeoutMs, false);
      return unwrap(b);
    },
    async renewSslOrder(token, args) {
      const parsed = RenewSslOrderArgs.parse(args);
      const b = await request(
        'POST',
        `/ssl/orders/${parsed.id}/renew`,
        token,
        parsed,
        undefined,
        slowWriteTimeoutMs,
        false,
      );
      return unwrap(b);
    },
    async reissueSslOrder(token, args) {
      const parsed = ReissueSslOrderArgs.parse(args);
      const b = await request(
        'POST',
        `/ssl/orders/${parsed.id}/reissue`,
        token,
        parsed,
        undefined,
        slowWriteTimeoutMs,
        false,
      );
      return unwrap(b);
    },
    async cancelSslOrder(token, args) {
      const parsed = CancelSslOrderArgs.parse(args);
      const b = await request('POST', `/ssl/orders/${parsed.id}/cancel`, token, parsed);
      return unwrap(b);
    },
    async updateSslOrder(token, args) {
      const { product_id, period, domain_amount, wildcard_domain_amount, ...changes } =
        UpdateSslOrderArgs.parse(args);
      const b = await request('PUT', `/ssl/orders/${changes.id}`, token, changes, undefined, undefined, false);
      const fixed = { product_id, period, domain_amount, wildcard_domain_amount };
      const ignored = Object.entries(fixed).filter(([, v]) => v !== undefined);
      if (ignored.length > 0) {
        const names = ignored.map(([k]) => k).join(', ');
        callContext
          .getStore()
          ?.notes.push(`Not changed, because it is fixed when ordered: ${names}.`);
      }
      return unwrap(b);
    },
    async updateSslApproverEmail(token, args) {
      const parsed = UpdateSslApproverEmailArgs.parse(args);
      const b = await request('PUT', `/ssl/orders/${parsed.id}/approver-email`, token, parsed, undefined, undefined, false);
      return unwrap(b);
    },
    async resendSslApproverEmail(token, args) {
      const parsed = ResendSslApproverEmailArgs.parse(args);
      const b = await request(
        'POST',
        `/ssl/orders/${parsed.id}/approver-email/resend`,
        token,
        parsed,
      );
      return unwrap(b);
    },
    async createCsr(token, args) {
      const parsed = CreateCsrArgs.parse(args);
      const b = await request('POST', '/ssl/csr', token, parsed, undefined, undefined, false);
      return unwrap(b);
    },
    async decodeCsr(token, args) {
      const parsed = DecodeCsrArgs.parse(args);
      const b = await request('POST', '/ssl/csr/decode', token, parsed, undefined, undefined, false);
      return unwrap(b);
    },
    async createSslOtpToken(token, args) {
      const parsed = CreateSslOtpTokenArgs.parse(args);
      const b = await request('POST', `/ssl/orders/${parsed.id}/otp-tokens`, token, parsed);
      return unwrap(b);
    },
    // Customer methods
    async listCustomers(token, args) {
      const query = toQuery(ListCustomersArgs.parse(args));
      return unwrap(await request('GET', `/customers${query}`, token));
    },
    async getCustomer(token, handle) {
      const b = await request('GET', `/customers/${pathSegment(handle)}`, token);
      return unwrap(b);
    },
    async createCustomer(token, args) {
      const parsed = CreateCustomerArgs.parse(args);
      const b = await request('POST', '/customers', token, parsed, undefined, undefined, false);
      return unwrap(b);
    },
    async updateCustomer(token, args) {
      const parsed = UpdateCustomerArgs.parse(args);
      const b = await request(
        'PUT',
        `/customers/${pathSegment(parsed.handle)}`,
        token,
        parsed,
        undefined,
        undefined,
        false,
      );
      return unwrap(b);
    },
    async deleteCustomer(token, handle) {
      const b = await request('DELETE', `/customers/${pathSegment(handle)}`, token);
      return unwrap(b);
    },
    // Email template methods
    async listEmailTemplates(token, args) {
      const query = toQuery(ListEmailTemplatesArgs.parse(args));
      return unwrap(await request('GET', `/emails${query}`, token));
    },
    async createEmailTemplate(token, args) {
      const parsed = CreateEmailTemplateArgs.parse(args);
      const b = await request('POST', '/emails', token, parsed);
      return unwrap(b);
    },
    async updateEmailTemplate(token, args) {
      const parsed = UpdateEmailTemplateArgs.parse(args);
      const b = await request('PUT', `/emails/${parsed.id}`, token, parsed);
      return unwrap(b);
    },
    async deleteEmailTemplate(token, id) {
      const b = await request('DELETE', `/emails/${id}`, token);
      return unwrap(b);
    },
    // Email verification methods
    async listEmailVerificationDomains(token, args) {
      const query = toQuery(ListEmailVerificationDomainsArgs.parse(args));
      return unwrap(await request('GET', `/customers/verifications/emails/domains${query}`, token));
    },
    async startEmailVerification(token, args) {
      const parsed = StartEmailVerificationArgs.parse(args);
      const b = await request('POST', '/customers/verifications/emails/start', token, parsed, undefined, undefined, false);
      return unwrap(b);
    },
    async restartEmailVerification(token, args) {
      const { handle: _notSent, ...body } = RestartEmailVerificationArgs.parse(args);
      const b = await request('POST', '/customers/verifications/emails/restart', token, body, undefined, undefined, false);
      return unwrap(b);
    },
    // EasyDmarc methods
    async getDmarc(token, args) {
      const parsed = GetDmarcArgs.parse(args);
      const params = new URLSearchParams();
      params.append('domain.name', parsed.domain.name);
      params.append('domain.extension', parsed.domain.extension);
      const b = await request('GET', `/easydmarcs?${params.toString()}`, token);
      return unwrap(b);
    },
    async listDmarcSubscriptions(token, args) {
      const query = toQuery(ListDmarcArgs.parse(args));
      return unwrap(await request('GET', `/easydmarcs/list${query}`, token));
    },
    async createDmarc(token, args) {
      const parsed = CreateDmarcArgs.parse(args);
      const b = await request('POST', '/easydmarcs', token, parsed);
      return unwrap(b);
    },
    async retryDmarc(token, args) {
      const parsed = RetryDmarcArgs.parse(args);
      const b = await request('POST', `/easydmarcs/${parsed.id}/retry`, token, parsed);
      return unwrap(b);
    },
    async dmarcSsoLogin(token, args) {
      const parsed = DmarcSsoLoginArgs.parse(args);
      const b = await request('GET', `/easydmarcs/${parsed.id}/sso`, token);
      return unwrap(b);
    },
    async deleteDmarc(token, id) {
      const b = await request('DELETE', `/easydmarcs/${id}`, token);
      return unwrap(b);
    },
    // SpamExperts methods
    async getSpamExpertsDomain(token, args) {
      const { domain_name, bundle } = SpamExpertsDomainArg.parse(args);
      // with_records brings the destinations and aliases that an update must send back.
      const path = `/spam-expert/domains/${pathSegment(domain_name)}${toQuery({ with_records: true, bundle })}`;
      return omitKeys(unwrap(await request('GET', path, token)), SPAM_FILTER_PASSWORDS);
    },
    async spamExpertsLoginUrl(token, args) {
      const parsed = SpamExpertsLoginUrlArgs.parse(args);
      const b = await request('POST', '/spam-expert/generate-login-url', token, parsed, undefined, undefined, false);
      return unwrap(b);
    },
    async createSpamExpertsDomain(token, args) {
      const parsed = CreateSpamExpertsDomainArgs.parse(args);
      const b = await request('POST', '/spam-expert/domains', token, parsed);
      return omitKeys(unwrap(b), SPAM_FILTER_PASSWORDS);
    },
    async updateSpamExpertsDomain(token, args) {
      const parsed = UpdateSpamExpertsDomainArgs.parse(args);
      const b = await request(
        'PUT',
        `/spam-expert/domains/${pathSegment(parsed.domain_name)}`,
        token,
        parsed,
      );
      return omitKeys(unwrap(b), SPAM_FILTER_PASSWORDS);
    },
    async deleteSpamExpertsDomain(token, args) {
      const { domain_name, bundle } = SpamExpertsDomainArg.parse(args);
      const path = `/spam-expert/domains/${pathSegment(domain_name)}${toQuery({ bundle })}`;
      return omitKeys(unwrap(await request('DELETE', path, token)), SPAM_FILTER_PASSWORDS);
    },
    // License methods
    async listLicensePrices(token, args) {
      const query = toQuery(ListLicensesArgs.parse(args));
      return omitKeys(unwrap(await request('GET', `/licenses${query}`, token)), ACTIVATION_CODE);
    },
    async listLicenseItems(token, args) {
      const query = toQuery(ListLicenseItemsArgs.parse(args));
      return unwrap(await request('GET', `/licenses/items${query}`, token));
    },
    async listPleskLicenses(token, args) {
      const query = toQuery(ListPleskLicensesArgs.parse(args));
      return omitKeys(
        unwrap(await request('GET', `/licenses/plesk${query}`, token)),
        ACTIVATION_CODE,
      );
    },
    async getPleskLicense(token, keyId) {
      const b = await request('GET', `/licenses/plesk/${keyId}`, token);
      return unwrap(b);
    },
    async getPleskKey(token, keyId) {
      const b = await request('GET', `/licenses/plesk/key/${keyId}`, token);
      return unwrap(b);
    },
    async createPleskLicense(token, args) {
      const parsed = CreatePleskLicenseArgs.parse(args);
      const b = await request('POST', '/licenses/plesk', token, parsed);
      return unwrap(b);
    },
    async updatePleskLicense(token, args) {
      const parsed = UpdatePleskLicenseArgs.parse(args);
      const b = await request('PUT', `/licenses/plesk/${parsed.key_id}`, token, parsed);
      return unwrap(b);
    },
    async resetPleskHwid(token, args) {
      const parsed = ResetPleskHwidArgs.parse(args);
      const b = await request(
        'POST',
        `/licenses/hwids/reset/${pathSegment(parsed.product)}/${parsed.key_id}`,
        token,
        parsed,
      );
      return unwrap(b);
    },
    async deletePleskLicense(token, keyId) {
      const b = await request('DELETE', `/licenses/plesk/${keyId}`, token);
      return unwrap(b);
    },
    async checkDomain(token, args) {
      const parsed = CheckDomainArgs.parse(args);
      return readCheckDomainResult(unwrap(await request('POST', '/domains/check', token, parsed)));
    },
  };
}
