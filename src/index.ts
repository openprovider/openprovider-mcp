#!/usr/bin/env node
/**
 * Openprovider MCP server: single-account stdio entrypoint.
 *
 *   OPENPROVIDER_USERNAME       your Openprovider API user
 *   OPENPROVIDER_PASSWORD       that user's password
 *   OPENPROVIDER_ALLOW_WRITES   "true" to enable tools that change the account
 *   OPENPROVIDER_TOOLSETS       optional list of tool groups to offer, such as "domains,dns"
 *   OPENPROVIDER_BASE_URL       optional API base (defaults to the production API)
 *
 * Credentials are used only to obtain an API token from Openprovider. They are
 * never written to disk and never logged. stdout carries only MCP protocol.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_BASE_URL } from './openprovider/client.js';
import { ConfigError, createServer, loadConfig, packageVersion } from './server.js';

/**
 * How long a stopping server waits for changes that are already on their way.
 * MCP clients built on the official SDK kill the process after 4 seconds.
 */
const DRAIN_MS = 3_500;

const say = (line: string): void => void process.stderr.write(`openprovider-mcp: ${line}\n`);

async function main(): Promise<void> {
  if (process.argv.includes('--version')) {
    process.stdout.write(`${packageVersion()}\n`);
    return;
  }
  const config = loadConfig(process.env);
  const { server, drain, runningChanges } = createServer(config);

  let stopping = false;
  const shutdown = async (): Promise<void> => {
    if (stopping) return;
    stopping = true;
    // Said right away, because the client can end the process at any moment.
    const running = runningChanges();
    if (running.length > 0) {
      say(
        `waiting for Openprovider to answer: ${running.join(', ')}. If no result follows, ` +
          'the change may still have been made. Check the account before you repeat it.',
      );
    }
    const unfinished = await drain(DRAIN_MS);
    if (unfinished.length > 0) {
      say(
        `stopped before Openprovider answered: ${unfinished.join(', ')}. ` +
          'The change may still have been made. Check the account before you repeat it.',
      );
    }
    await server.close();
    process.exit(0);
  };
  const stop = (): void => {
    shutdown().catch(() => process.exit(1));
  };
  // The client is gone when stdin closes. Without this the process can outlive it.
  process.stdin.on('close', stop);
  process.stdin.on('end', stop);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // Writing to a client that has gone away fails with EPIPE.
  process.stdout.on('error', stop);
  // Without a listener, a closed log pipe would end the process in the middle of a change.
  process.stderr.on('error', () => undefined);
  server.onerror = (err) => say(`protocol error: ${err.message}`);
  process.on('unhandledRejection', (reason) => {
    say(`unexpected error: ${reason instanceof Error ? reason.message : String(reason)}`);
  });

  await server.connect(new StdioServerTransport());
  const mode = config.allowWrites
    ? 'read-write'
    : 'read-only, set OPENPROVIDER_ALLOW_WRITES=true to enable changes';
  const host = new URL(config.baseUrl ?? DEFAULT_BASE_URL).host;
  say(`version ${packageVersion()} ready, ${mode}, API ${host}`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`openprovider-mcp: ${err instanceof ConfigError ? '' : 'fatal: '}${message}\n`);
  process.exit(1);
});
