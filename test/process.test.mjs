import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { loadConfig } from '../build/server.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startHarness } from './support/harness.mjs';
import { MOCK_PASSWORD, MOCK_USER, startMockOpenprovider } from './support/mock-openprovider.mjs';

let mock;
before(async () => {
  mock = await startMockOpenprovider();
});
beforeEach(() => mock.reset());
after(() => mock.close());

const ENV = { OPENPROVIDER_USERNAME: MOCK_USER, OPENPROVIDER_PASSWORD: MOCK_PASSWORD };

/** Runs the shipped file the way an MCP client does. */
function start(env = {}, args = []) {
  const child = spawn(process.execPath, ['dist/index.js', ...args], {
    env: { OPENPROVIDER_BASE_URL: mock.url, ...env },
  });
  const out = { stdout: '', stderr: '' };
  child.stdout.on('data', (d) => (out.stdout += d));
  child.stderr.on('data', (d) => (out.stderr += d));
  const exited = once(child, 'close').then(([code]) => ({ code, ...out }));
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const callTool = (name, args) =>
    send({ id: 2, method: 'tools/call', params: { name, arguments: args } });
  send({
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } },
  });
  return { child, exited, callTool };
}

const REGISTER = {
  domain: { name: 'private-name', extension: 'com' },
  period: 1,
  owner_handle: 'XX000001-XX',
};

test('closing the client lets a running registration finish, then stops the process', async () => {
  const { child, exited, callTool } = start({ ...ENV, OPENPROVIDER_ALLOW_WRITES: 'true' });
  mock.on('POST /domains', async () => {
    child.stdin.end();
    await new Promise((r) => setTimeout(r, 300));
    return { body: { code: 0, data: { id: 42 } } };
  });
  callTool('register_domain', REGISTER);
  const { code, stdout, stderr } = await exited;
  assert.equal(code, 0);
  assert.equal(mock.count('POST', '/domains'), 1);
  for (const line of stdout.trim().split('\n')) assert.equal(JSON.parse(line).jsonrpc, '2.0');
  assert.match(stderr, /register_domain ok \d+ms id=42/);
  assert.doesNotMatch(stderr, /private-name|mock-password|stopped before/);
});

test('a client that quits during a registration leaves a warning in its log', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['dist/index.js'],
    env: { ...ENV, OPENPROVIDER_BASE_URL: mock.url, OPENPROVIDER_ALLOW_WRITES: 'true' },
    stderr: 'pipe',
  });
  let log = '';
  transport.stderr.on('data', (d) => (log += d));
  const client = new Client({ name: 't', version: '0' });
  await client.connect(transport);
  const sent = new Promise((resolve) => {
    mock.on('POST /domains', () => {
      resolve();
      return 'hang';
    });
  });
  client.callTool({ name: 'register_domain', arguments: REGISTER }).catch(() => undefined);
  await sent;
  await client.close();
  assert.match(log, /register_domain\..*may still have been made/);
});

test('a closed log does not stop the server', async () => {
  const { child, exited, callTool } = start({ ...ENV, OPENPROVIDER_ALLOW_WRITES: 'true' });
  child.stderr.destroy();
  mock.on('GET /tags', () => {
    child.stdin.end();
    return undefined;
  });
  callTool('register_domain', {});
  callTool('list_tags', {});
  const { code, stdout } = await exited;
  assert.equal(code, 0);
  assert.equal(stdout.trim().split('\n').length, 3);
});

test('missing credentials are reported by name', async () => {
  const { code, stderr } = await start({ OPENPROVIDER_USERNAME: 'x' }).exited;
  assert.equal(code, 1);
  assert.match(stderr, /OPENPROVIDER_PASSWORD/);
});

test('the password is only sent over https, or to this machine', () => {
  const load = (url) => loadConfig({ ...ENV, OPENPROVIDER_BASE_URL: url });
  assert.throws(() => load('http://api.example.com'), /https/);
  assert.equal(load('https://api.example.com/v1/').baseUrl, 'https://api.example.com/v1');
  const older = { ...ENV, OPENPROVIDER_API_URL: 'http://api.example.com' };
  assert.throws(() => loadConfig(older), /OPENPROVIDER_API_URL must use https/);
  assert.equal(load('http://127.0.0.1:8080').baseUrl, 'http://127.0.0.1:8080');
});

test('without OPENPROVIDER_ALLOW_WRITES nothing can be changed', async () => {
  assert.equal(loadConfig(ENV).allowWrites, false);
  const h = await startHarness({ allowWrites: false });
  assert.match((await h.call('register_domain', REGISTER)).text, /^Error \(read_only\)/);
  const texted = await h.call('get_domain_authcode', { id: 5, sending_type: 'sms' });
  assert.match(texted.text, /^Error \(read_only\)/);
  assert.equal(h.mock.requests.length, 0);
  await h.close();
});

test('OPENPROVIDER_TOOLSETS limits what is offered', async () => {
  const { toolsets } = loadConfig({ ...ENV, OPENPROVIDER_TOOLSETS: 'dns, ssl' });
  const h = await startHarness({ toolsets });
  const names = (await h.client.listTools()).tools.map((t) => t.name);
  assert.ok(names.includes('update_dns_zone') && names.includes('create_ssl_order'));
  assert.ok(!names.includes('register_domain') && !names.includes('list_customers'));
  assert.match((await h.call('list_domains')).text, /^Error \(tool_disabled\)/);
  await h.close();
  assert.throws(() => loadConfig({ ...ENV, OPENPROVIDER_TOOLSETS: 'dsn' }), /dsn/);
});
