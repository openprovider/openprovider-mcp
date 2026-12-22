#!/usr/bin/env node
/**
 * Benchmark of the built server against a mock Openprovider API.
 *
 *   npm run build && npm run bench            human-readable
 *   npm run bench -- --json                   machine-readable
 *   npm run bench -- --server <path/index.js> compare another build
 *
 * The mock answers instantly, so the call times are this server's own overhead.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { MOCK_PASSWORD, MOCK_USER, startMockOpenprovider } from '../test/support/mock-openprovider.mjs';

const flag = (name) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
};
const serverPath = flag('--server') ?? fileURLToPath(new URL('../dist/index.js', import.meta.url));
const pct = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const round = (n) => Math.round(n * 100) / 100;

const mock = await startMockOpenprovider();
const env = (extra = {}) => ({
  PATH: process.env.PATH,
  OPENPROVIDER_USERNAME: MOCK_USER,
  OPENPROVIDER_PASSWORD: MOCK_PASSWORD,
  OPENPROVIDER_BASE_URL: mock.url,
  OPENPROVIDER_API_URL: mock.url,
  OPENPROVIDER_ALLOW_WRITES: 'true',
  ...extra,
});

async function open(extra) {
  const t0 = performance.now();
  const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath], env: env(extra), stderr: 'ignore' });
  const client = new Client({ name: 'bench', version: '0' });
  await client.connect(transport);
  return { client, pid: transport.pid, readyMs: performance.now() - t0 };
}
async function timed(n, fn) {
  const xs = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    await fn(i);
    xs.push(performance.now() - t0);
  }
  return { p50: round(pct(xs, 0.5)), p95: round(pct(xs, 0.95)) };
}
const rssMb = (pid) => {
  try {
    return round(Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024);
  } catch {
    return round(Number(spawnSync('ps', ['-o', 'rss=', '-p', String(pid)]).stdout) / 1024);
  }
};

const starts = [];
for (let i = 0; i < 10; i++) {
  const s = await open();
  starts.push(s.readyMs);
  await s.client.close();
}

const { client, pid } = await open();
const listing = await client.listTools();
const listed = JSON.stringify(listing).length;
const readOnly = await open({ OPENPROVIDER_ALLOW_WRITES: 'false' });
const roListing = await readOnly.client.listTools();
await readOnly.client.close();

const check = { name: 'check_domain', arguments: { domains: [{ name: 'example', extension: 'com' }] } };
const first = await client.callTool(check);
// A build that ignores the base URL would send its logins to the live API.
if (first.isError || mock.count('POST', '/auth/login') !== 1) {
  console.error('bench: the server did not log in to the mock, stopping before it reaches a live API');
  await client.close();
  await mock.close();
  process.exit(1);
}
const domains = await client.callTool({ name: 'list_domains', arguments: { limit: 100 } });
const rssIdle = rssMb(pid);

const result = {
  server: serverPath,
  node: process.version,
  start_to_ready_ms: { p50: round(pct(starts, 0.5)), p95: round(pct(starts, 0.95)) },
  tools: listing.tools.length,
  tools_list_bytes: listed,
  tools_list_tokens_estimate: Math.round(listed / 4),
  read_only_tools: roListing.tools.length,
  read_only_list_bytes: JSON.stringify(roListing).length,
  tools_list_ms: await timed(200, () => client.listTools()),
  call_check_domain_ms: await timed(500, () => client.callTool(check)),
  call_list_100_domains_ms: await timed(200, () => client.callTool({ name: 'list_domains', arguments: { limit: 100 } })),
  list_100_domains_bytes: domains.content[0].text.length,
  rss_mb: rssIdle,
};
const t0 = performance.now();
await Promise.all(Array.from({ length: 1000 }, () => client.callTool(check)));
result.concurrent_1000_calls_per_s = Math.round(1000 / ((performance.now() - t0) / 1000));
result.rss_mb_after_load = rssMb(pid);

await client.close();
await mock.close();

if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
else for (const [k, v] of Object.entries(result)) console.log(k.padEnd(30), typeof v === 'object' ? JSON.stringify(v) : v);
