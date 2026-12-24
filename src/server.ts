/**
 * The MCP server itself: configuration, the tool list a client may see, and the
 * dispatch of one tool call. Transport and process handling live in index.ts.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type ProgressNotification,
} from '@modelcontextprotocol/sdk/types.js';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { readFileSync } from 'node:fs';
import type { Principal } from './auth/principal.js';
import { TOOL_ANNOTATIONS } from './annotations.js';
import { callContext } from './call-context.js';
import { createOpenproviderClient } from './openprovider/client.js';
import { createOpenproviderTokenManager } from './openprovider/token-manager.js';
import { buildTools, type Tool } from './registry.js';
import { assertNoUnknownKeys } from './unknown-keys.js';
import { formatValidationError } from './validation-error.js';

export interface ServerConfig {
  username: string;
  password: string;
  baseUrl?: string;
  /** False hides and refuses every tool that can change the account. */
  allowWrites: boolean;
  /** Offers only the tools of these groups. All groups when left out. */
  toolsets?: Toolset[];
}

/** Checked in order. A tool belongs to the first group whose pattern fits its name. */
const TOOLSETS = {
  ssl: /ssl|csr/,
  licenses: /plesk|license/,
  customers: /customer|contact|email_verification|tag/,
  email: /email|dmarc|spam_experts/,
  dns: /dns|nameserver|ns_group|domain_token/,
  domains: /./,
} as const;
export type Toolset = keyof typeof TOOLSETS;

export function toolsetOf(name: string): Toolset {
  const groups = Object.keys(TOOLSETS) as Toolset[];
  return groups.find((g) => TOOLSETS[g].test(name)) ?? 'domains';
}

function parseToolsets(value: string | undefined): Toolset[] | undefined {
  const names = (value ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (names.length === 0) return undefined;
  const wrong = names.filter((n) => !Object.hasOwn(TOOLSETS, n));
  if (wrong.length > 0) {
    throw new ConfigError(
      `OPENPROVIDER_TOOLSETS does not know ${wrong.join(', ')}. Use any of: ${Object.keys(TOOLSETS).join(', ')}.`,
    );
  }
  return names as Toolset[];
}

export class ConfigError extends Error {}

/** Reads the configuration from the environment. Throws ConfigError with a message for the user. */
export function loadConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const username = env.OPENPROVIDER_USERNAME?.trim() ?? '';
  const password = env.OPENPROVIDER_PASSWORD ?? '';
  const missing = [
    ...(username ? [] : ['OPENPROVIDER_USERNAME']),
    ...(password ? [] : ['OPENPROVIDER_PASSWORD']),
  ];
  if (missing.length > 0) {
    throw new ConfigError(
      `missing required environment variable(s): ${missing.join(', ')}. ` +
        'Set them to the username and password of an Openprovider API user.',
    );
  }
  // OPENPROVIDER_API_URL is the name the published npm package documents.
  const urlName = env.OPENPROVIDER_BASE_URL?.trim() ? 'OPENPROVIDER_BASE_URL' : 'OPENPROVIDER_API_URL';
  const baseUrl = env[urlName]?.trim().replace(/\/+$/, '');
  if (baseUrl) assertSafeBaseUrl(urlName, baseUrl);
  const toolsets = parseToolsets(env.OPENPROVIDER_TOOLSETS);
  return {
    username,
    password,
    ...(baseUrl ? { baseUrl } : {}),
    allowWrites: env.OPENPROVIDER_ALLOW_WRITES?.trim().toLowerCase() === 'true',
    ...(toolsets ? { toolsets } : {}),
  };
}

/** The base URL receives the account password, so plain HTTP is only accepted on this machine. */
function assertSafeBaseUrl(name: string, baseUrl: string): void {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ConfigError(`${name} is not a valid URL.`);
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new ConfigError(`${name} must use https, because it receives the password.`);
  }
}

export function packageVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  return pkg.version;
}

const LOCAL_TENANT = 'local';

function isReadOnlyTool(name: string): boolean {
  return TOOL_ANNOTATIONS[name]?.readOnlyHint === true;
}

/**
 * Without OPENPROVIDER_ALLOW_WRITES only read-only tools are offered, and
 * get_domain_authcode: it changes nothing, but clients should ask before using it.
 */
export function availableReadOnly(name: string): boolean {
  return isReadOnlyTool(name) || name === 'get_domain_authcode';
}

/**
 * Leaves out what the model pays for on every request and learns nothing from.
 * The server refuses unknown fields and empty names with a clear message anyway.
 */
function withoutNoise(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(withoutNoise);
  if (schema === null || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([k, v]) => !(k === 'additionalProperties' && v === false))
      .filter(([k, v]) => !(k === 'minLength' && v === 1))
      .map(([k, v]) => [k, withoutNoise(v)]),
  );
}

function describeTool(tool: Tool) {
  // Several clients cannot follow $ref, so repeated parts are written out.
  const { $schema: _dialect, ...inputSchema } = withoutNoise(
    zodToJsonSchema(tool.inputSchema as Parameters<typeof zodToJsonSchema>[0], {
      $refStrategy: 'none',
    }),
  ) as Record<string, unknown>;
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: inputSchema as { type: 'object' },
    annotations: TOOL_ANNOTATIONS[tool.name],
  };
}

const PROGRESS_INTERVAL_MS = 15_000;

export interface OpenproviderServer {
  server: Server;
  /**
   * Cancels reads and retries, then waits for changes that Openprovider may
   * already be carrying out. Resolves to the tools that were still running.
   */
  drain(timeoutMs: number): Promise<string[]>;
  /** The changes that are waiting for Openprovider right now. */
  runningChanges(): string[];
}

export function createServer(config: ServerConfig): OpenproviderServer {
  // One account, so the token cache is a single in-process slot.
  let cached: { token: string; expiresAt: Date } | null = null;
  const upstream = config.baseUrl ? { baseUrl: config.baseUrl } : {};
  const tokenManager = createOpenproviderTokenManager({
    ...upstream,
    fetchCredentials: () =>
      Promise.resolve({ username: config.username, password: config.password }),
    cache: {
      get: () => Promise.resolve(cached),
      set: (_tenant, value) => {
        cached = value;
      },
      clear: () => {
        cached = null;
      },
    },
  });
  const openproviderClient = createOpenproviderClient({
    ...upstream,
    refreshToken: (rejected) => tokenManager.refresh(LOCAL_TENANT, rejected),
  });

  /**
   * The tool handlers take a Principal because the hosted multi-tenant build
   * uses it for tenant scoping. Here there is exactly one identity, and it
   * grants nothing beyond the configured Openprovider account.
   */
  const principal: Principal = {
    kind: 'service',
    tenantId: LOCAL_TENANT,
    apiKeyId: 'local',
    subject: 'local',
    scopes: config.allowWrites ? ['mcp:read', 'mcp:write'] : ['mcp:read'],
  };

  const all = buildTools({ openproviderClient, tokenManager });
  const byName = new Map(all.map((t) => [t.name, t]));
  const inToolsets = (name: string) => config.toolsets?.includes(toolsetOf(name)) ?? true;
  const allowed = (name: string) => config.allowWrites || availableReadOnly(name);
  // One signal per call. AbortSignal.any() with a signal that lives as long as the
  // server gets slower with every call: Node keeps a list of all of them on it.
  let stopping = false;
  const running = new Set<AbortController>();
  const runningWrites = new Map<symbol, { name: string; done: Promise<unknown> }>();
  // The list never changes while the process runs, so it is built once, on first use.
  let listing: { tools: ReturnType<typeof describeTool>[] } | undefined;

  const server = new Server(
    { name: 'openprovider-mcp', version: packageVersion() },
    {
      capabilities: { tools: {} },
      // A client that gives up waiting never sees the server's own warning.
      ...(config.allowWrites
        ? {
            instructions:
              'Changes to an Openprovider account can take up to two minutes and are often paid. ' +
              'If a change times out or its result is missing, look up the current state first. ' +
              'Never repeat it blindly.',
          }
        : {}),
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => {
    listing ??= { tools: all.filter((t) => inToolsets(t.name) && allowed(t.name)).map(describeTool) };
    return Promise.resolve(listing);
  });

  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const { name } = req.params;
    const args = req.params.arguments ?? {};
    const tool = byName.get(name);
    const startedAt = Date.now();
    const refuse = (code: string, message: string) => {
      // An unknown name is the client's own text, so it stays out of the log.
      logCall(tool ? name : 'unknown tool', startedAt, code, args.id);
      return failure(code, message);
    };
    if (!tool) return refuse('tool_not_found', `Unknown tool: ${name}`);
    if (!inToolsets(name)) {
      return refuse(
        'tool_disabled',
        `${name} is in the "${toolsetOf(name)}" group, which OPENPROVIDER_TOOLSETS leaves out.`,
      );
    }
    const sendsCode = name === 'get_domain_authcode' && args.sending_type !== undefined;
    if (!allowed(name) || (sendsCode && !config.allowWrites)) {
      return refuse(
        'read_only',
        (sendsCode
          ? 'sending_type makes Openprovider send a message to the owner'
          : `${name} can change the Openprovider account`) +
          ', and this server is running read-only. To allow changes, the user has to set OPENPROVIDER_ALLOW_WRITES=true in the MCP client configuration and restart the server.',
      );
    }
    let parsed: unknown;
    try {
      assertNoUnknownKeys(tool.inputSchema, args);
      parsed = tool.inputSchema.parse(args);
    } catch (err) {
      return refuse('validation_failed', formatValidationError(err));
    }
    const notes: string[] = [];
    const cancel = new AbortController();
    if (extra.signal.aborted || stopping) cancel.abort();
    extra.signal.addEventListener('abort', () => cancel.abort(), { once: true });
    running.add(cancel);
    const stopProgress = reportProgress(req.params._meta?.progressToken, name, extra);
    const call = callContext.run({ signal: cancel.signal, notes }, () => tool.handler(parsed, principal));
    const key = Symbol(name);
    if (!availableReadOnly(name) || sendsCode) runningWrites.set(key, { name, done: call.catch(() => undefined) });
    try {
      const result = await call;
      logCall(name, startedAt, 'ok', args.id ?? (result as { id?: unknown } | undefined)?.id);
      return {
        content: [
          // Compact JSON: indentation is about 40% of a list result and the model pays for it.
          { type: 'text' as const, text: JSON.stringify(result ?? {}) },
          ...(notes.length > 0
            ? [{ type: 'text' as const, text: `Note: ${notes.join(' ')}` }]
            : []),
        ],
      };
    } catch (err) {
      // Pass on the real reason (Openprovider code and description).
      const raw = (err as { code?: unknown }).code;
      const code = typeof raw === 'string' ? raw : 'internal_error';
      logCall(name, startedAt, code, args.id);
      return failure(code, err instanceof Error ? err.message : String(err));
    } finally {
      stopProgress();
      running.delete(cancel);
      runningWrites.delete(key);
    }
  });

  const runningChanges = () => [...runningWrites.values()].map((w) => w.name);

  return {
    server,
    async drain(timeoutMs) {
      stopping = true;
      for (const call of running) call.abort();
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        Promise.all([...runningWrites.values()].map((w) => w.done)),
        new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs))),
      ]);
      clearTimeout(timer);
      return runningChanges();
    },
    runningChanges,
  };
}

/**
 * One line per change and per failure. Of the arguments only a numeric id is
 * logged. The others hold names, addresses and codes.
 */
function logCall(name: string, startedAt: number, outcome: string, id: unknown): void {
  if (outcome === 'ok' && isReadOnlyTool(name)) return;
  const now = new Date();
  process.stderr.write(
    `${now.toISOString()} ${name} ${outcome} ${now.getTime() - startedAt}ms` +
      `${Number.isInteger(Number(id)) && id !== null ? ` id=${Number(id)}` : ''}\n`,
  );
}

/** Keeps clients that asked for progress from timing out while a registry takes its time. */
function reportProgress(
  progressToken: string | number | undefined,
  name: string,
  extra: { sendNotification: (n: ProgressNotification) => Promise<void> },
): () => void {
  if (progressToken === undefined) return () => undefined;
  let progress = 0;
  const timer = setInterval(() => {
    progress += 1;
    const message = `${name} is still waiting for Openprovider`;
    extra
      .sendNotification({
        method: 'notifications/progress',
        params: { progressToken, progress, message },
      })
      .catch(() => undefined);
  }, PROGRESS_INTERVAL_MS);
  return () => clearInterval(timer);
}

function failure(code: string, message: string) {
  return { content: [{ type: 'text' as const, text: `Error (${code}): ${message}` }], isError: true };
}
