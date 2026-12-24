import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createOpenproviderClient } from '../build/openprovider/client.js';
import { redactSensitive } from '../build/observability/redact.js';
import { startHarness } from './support/harness.mjs';

const REGISTER = {
  domain: { name: 'example', extension: 'com' },
  period: 1,
  owner_handle: 'XX000001-XX',
};

let h;
beforeEach(async () => {
  h = await startHarness();
});
afterEach(() => h.close());

test('a registration with an unknown outcome is sent once and reported as unknown', async () => {
  const undecided = { code: 999, desc: 'Unknown error' };
  for (const answer of [
    'drop',
    { status: 502, body: 'bad gateway' },
    { status: 500, body: undecided },
    { body: undecided },
    { body: 'null' },
  ]) {
    h.mock.reset();
    h.mock.on('POST /domains', () => answer);
    const result = await h.call('register_domain', REGISTER);
    assert.equal(h.mock.count('POST', '/domains'), 1);
    assert.match(result.text, /^Error \(outcome_unknown\)/);
  }
});

test('an HTML error page stays out of the message', async () => {
  let body;
  h.mock.on('GET /tags', () => ({ status: 502, body }));
  for (body of ['<!DOCTYPE html><title>502', 'Bad Gateway<br><p>Try later.</p>', '<h2>Bad Gateway</h2>']) {
    assert.equal(
      (await h.call('list_tags')).text,
      'Error (upstream_error): Openprovider is not reachable right now (HTTP 502).',
    );
  }
  for (body of ['no field <domain>, received<expected', 'Unexpected literal <p> in field']) {
    assert.ok((await h.call('list_tags')).text.includes(body));
  }
});

// Openprovider needs over a minute to list every extension at once.
test('list_tlds never asks for every extension at once', async () => {
  await h.call('list_tlds');
  assert.equal(h.mock.last().query.get('limit'), '100');
  await h.call('list_tlds', { limit: 500 });
  assert.equal(h.mock.last().query.get('limit'), '500');
});

test('a write that never left this machine is not reported as possibly done', async () => {
  await h.call('list_tags');
  await h.mock.close();
  // Let the client notice that its open connection is gone, so it has to connect again.
  await new Promise((r) => setTimeout(r, 100));
  const result = await h.call('register_domain', REGISTER);
  assert.match(result.text, /^Error \(openprovider_unreachable\)/);
  assert.doesNotMatch(result.text, /may (still )?have/i);
  h.mock.close = () => Promise.resolve();
});

test('an expired token is renewed and the registration goes through once', async () => {
  const code = 196;
  for (const status of [401, 500, 200]) {
    // Its own server, because a new token that is rejected again is not replaced for a minute.
    const own = await startHarness();
    let accepted = 0;
    own.mock.on('POST /domains', (_req, nth) => {
      if (nth === 1) return { status, body: { code, desc: 'Authentication/Authorization Failed' } };
      accepted += 1;
      return undefined;
    });
    const result = await own.call('register_domain', REGISTER);
    assert.equal(result.failed, false, `HTTP ${status}: ${result.text}`);
    assert.equal(accepted, 1);
    assert.equal(own.mock.count('POST', '/auth/login'), 2);
    await own.close();
  }
});

test('a new session that is rejected as well does not start a login per call', async () => {
  h.mock.on('GET /tags', () => ({ status: 401, body: { code: 196, desc: 'Failed' } }));
  for (let i = 0; i < 4; i++) assert.equal((await h.call('list_tags')).failed, true);
  assert.match((await h.call('list_tags')).text, /rejects the new session/);
  assert.equal(h.mock.count('POST', '/auth/login'), 2);
  assert.equal((await h.call('get_domain', { id: 1000 })).failed, false);
});

test('a short rate limit is waited out, a long one is reported at once', async () => {
  const limited = (seconds) => ({ status: 429, headers: { 'retry-after': seconds }, body: '' });
  h.mock.on('GET /tags', (_req, nth) => (nth === 1 ? limited('1') : undefined));
  const started = Date.now();
  assert.equal((await h.call('list_tags')).failed, false);
  assert.ok(Date.now() - started >= 1000);

  h.mock.on('GET /tags', () => limited('3600'));
  const sent = h.mock.count('GET', '/tags');
  assert.match((await h.call('list_tags')).text, /^Error \(rate_limited\)/);
  assert.equal(h.mock.count('GET', '/tags'), sent + 1);
});

test('a block by Openprovider is not prolonged by trying again', async () => {
  const blocked = { status: 429, body: { code: 4007, desc: 'API access temporarily blocked' } };
  h.mock.on('GET /tags', () => blocked);
  assert.match((await h.call('list_tags')).text, /^Error \(rate_limited\).*5 minutes/);
  assert.equal(h.mock.count('GET', '/tags'), 1);
});

test('a login that is rate limited is not repeated by the next call', async () => {
  h.mock.on('POST /auth/login', () => ({ status: 429, body: '' }));
  for (let i = 0; i < 2; i++) {
    assert.match((await h.call('list_tags')).text, /^Error \(rate_limited\)/);
  }
  assert.equal(h.mock.count('POST', '/auth/login'), 1);
});

test('the reason a registry gives reaches the user', async () => {
  const body = { code: 399, desc: 'Domain provider error', data: 'Owner postal code invalid' };
  h.mock.on('POST /domains', () => ({ status: 500, body }));
  assert.match((await h.call('register_domain', REGISTER)).text, /Owner postal code invalid/);
});

test('a transfer code that is texted to the owner is asked for once', async () => {
  h.mock.on('GET /domains/5/authcode', () => ({ status: 503, body: '' }));
  const result = await h.call('get_domain_authcode', { id: 5, sending_type: 'sms' });
  assert.match(result.text, /^Error \(outcome_unknown\)/);
  assert.equal(h.mock.count('GET', '/domains/5/authcode'), 1);
});

test('both spellings of an internationalized domain are the same domain', async () => {
  const domain = { name: 'xn--mnchen-3ya', extension: 'de' };
  h.mock.on('GET /domains/7', () => ({ body: { code: 0, data: { id: 7, domain } } }));
  const wanted = { id: 7, period: 1, domain: { name: 'münchen', extension: 'de' } };
  assert.equal((await h.call('renew_domain', wanted)).failed, false);
  await h.call('update_dns_zone', {
    domain: wanted.domain,
    records: { remove: [{ name: 'www.xn--mnchen-3ya.de', type: 'A', value: '192.0.2.1', ttl: 900 }] },
  });
  assert.equal(h.mock.last().body.records.remove[0].name, 'www');
});

test('an SSL update names the fields it could not change', async () => {
  const { note } = await h.call('update_ssl_order', { id: 5, period: 2, autorenew: 'on' });
  assert.match(note, /Not changed, because it is fixed when ordered: period\./);
  assert.deepEqual(h.mock.last().body, { id: 5, autorenew: 'on' });
});

test('an answer that is not JSON leaves a write unknown and a read failed', async () => {
  h.mock.on('POST /domains', () => ({ body: '<html>' }));
  h.mock.on('GET /tags', () => ({ body: '<html>' }));
  assert.match((await h.call('register_domain', REGISTER)).text, /^Error \(outcome_unknown\)/);
  assert.match((await h.call('list_tags')).text, /^Error \(upstream_error\)/);
});

test('a read is repeated after an outage but not after a refusal', async () => {
  h.mock.on('GET /tags', (_req, nth) => (nth === 1 ? { status: 503, body: '' } : undefined));
  assert.equal((await h.call('list_tags')).failed, false);
  assert.equal(h.mock.count('GET', '/tags'), 2);

  h.mock.on('GET /domains/7', () => ({ status: 500, body: { code: 9999, desc: 'No such object' } }));
  const refused = await h.call('get_domain', { id: 7 });
  assert.match(refused.text, /No such object.*9999/);
  assert.equal(h.mock.count('GET', '/domains/7'), 1);
});

test('a refusal inside HTTP 200 is a failure, a remark is not', async () => {
  h.mock.on('POST /domains', () => ({ body: { code: 920, desc: 'Not enough money' } }));
  assert.match((await h.call('register_domain', REGISTER)).text, /^Error \(insufficient_balance\)/);

  h.mock.on('POST /domains', () => ({
    body: { code: 20001, desc: 'Verification email in progress', data: { id: 1, status: 'ACT' } },
  }));
  const remark = await h.call('register_domain', REGISTER);
  assert.equal(remark.data.status, 'ACT');
  assert.match(remark.note, /Verification email in progress/);

  h.mock.on('GET /tags', () => ({
    body: { code: 0, data: { results: [] }, warnings: [{ code: 7, desc: 'Deprecated' }] },
  }));
  assert.match((await h.call('list_tags')).note, /Deprecated/);
});

test('a change to a domain by a wrong id changes nothing', async () => {
  const wrong = { id: 1000, domain: { name: 'other', extension: 'com' } };
  for (const [tool, args] of [
    ['renew_domain', { ...wrong, period: 1 }],
    ['delete_domain', wrong],
    ['reset_domain_authcode', wrong],
    ['approve_domain_transfer', { ...wrong, approve: 1 }],
    ['restart_domain_operation', wrong],
    ['restore_domain', wrong],
  ]) {
    assert.match((await h.call(tool, args)).text, /example0\.com, not other\.com/);
  }
  assert.deepEqual([...new Set(h.mock.requests.slice(1).map((r) => r.method))], ['GET']);
});

test('a domain that can no longer be read by its id is still restored', async () => {
  h.mock.on('GET /domains/1000', () => ({ status: 500, body: { code: 320, desc: 'Not found' } }));
  await h.call('restore_domain', { id: 1000, domain: { name: 'example0', extension: 'com' } });
  assert.equal(h.mock.count('POST', '/domains/1000/restore'), 1);
});

test('a restore is not sent when the check of its id gets no clear answer', async () => {
  for (const code of [999, 4007]) {
    h.mock.reset();
    h.mock.on('GET /domains/1000', () => ({ status: 500, body: { code, desc: 'No answer' } }));
    const args = { id: 1000, domain: { name: 'example0', extension: 'com' } };
    assert.equal((await h.call('restore_domain', args)).failed, true);
    assert.equal(h.mock.count('POST', '/domains/1000/restore'), 0);
  }
});

test('refused credentials are tried once, not once per call', async () => {
  h.mock.on('POST /auth/login', () => ({ status: 500, body: { code: 196, desc: 'Failed' } }));
  for (let i = 0; i < 4; i++) {
    assert.match((await h.call('list_tags')).text, /OPENPROVIDER_USERNAME/);
  }
  assert.equal(h.mock.count('POST', '/auth/login'), 1);
});

test('a login is repeated after an outage but not after a refusal', async () => {
  h.mock.on('POST /auth/login', (_req, nth) => (nth === 1 ? { status: 503, body: '' } : undefined));
  assert.equal((await h.call('list_tags')).failed, false);
  assert.equal(h.mock.count('POST', '/auth/login'), 2);

  const other = await startHarness();
  other.mock.on('POST /auth/login', () => ({ status: 500, body: { code: 10006, desc: '2FA' } }));
  assert.match((await other.call('list_tags')).text, /^Error \(openprovider_2fa_enabled\)/);
  assert.equal(other.mock.count('POST', '/auth/login'), 1);
  await other.close();
});

test('a login answer without a token is a failure', async () => {
  h.mock.on('POST /auth/login', () => ({ body: { code: 0, data: {} } }));
  assert.equal((await h.call('list_tags')).failed, true);
  assert.equal(h.mock.count('GET', '/tags'), 0);
});

test('parallel calls share one login and stay within fifty requests at a time', async () => {
  let active = 0;
  let peak = 0;
  let open;
  const gate = new Promise((r) => (open = r));
  h.mock.on('GET /tags', async () => {
    peak = Math.max(peak, ++active);
    // Hold the first fifty together, long enough for one more to show up.
    if (active === 50) setTimeout(open, 200);
    await gate;
    active--;
  });
  const results = await Promise.all(Array.from({ length: 120 }, () => h.call('list_tags')));
  assert.ok(results.every((r) => !r.failed));
  assert.equal(peak, 50);
  assert.equal(h.mock.count('POST', '/auth/login'), 1);
});

test('cancelling a registration does not cut it off', async () => {
  const cancel = new AbortController();
  let cutOff;
  h.mock.on('POST /domains', async (req) => {
    cancel.abort();
    await new Promise((r) => setTimeout(r, 200));
    cutOff = req.disconnected();
  });
  await assert.rejects(h.call('register_domain', REGISTER, { signal: cancel.signal }));
  assert.deepEqual(await h.drain(2000), []);
  assert.equal(cutOff, false);
});

/** Leaves GET /tags without an answer for two seconds. Resolves to true when the server hangs up before that. */
function hangingRead(whenAsked) {
  return new Promise((hungUp) =>
    h.mock.on('GET /tags', async (req) => {
      whenAsked();
      for (let i = 0; i < 200 && !req.disconnected(); i++) await new Promise((r) => setTimeout(r, 10));
      hungUp(req.disconnected());
      return { body: { code: 0, data: {} } };
    }),
  );
}

test('cancelling a read cuts it off', async () => {
  const cancel = new AbortController();
  const hungUp = hangingRead(() => cancel.abort());
  await assert.rejects(h.call('list_tags', {}, { signal: cancel.signal }));
  assert.equal(await hungUp, true);
});

test('a server that stops cuts off its reads and starts no new ones', async () => {
  const hungUp = hangingRead(() => void h.drain(2000));
  assert.match((await h.call('list_tags')).text, /cancelled/);
  assert.equal(await hungUp, true);
  assert.match((await h.call('list_tags')).text, /cancelled/);
  assert.equal(h.mock.count('GET', '/tags'), 1);
});

test('cancelling a read stops its retries', async () => {
  const cancel = new AbortController();
  h.mock.on('GET /tags', () => {
    cancel.abort();
    return { status: 503, body: '' };
  });
  await assert.rejects(h.call('list_tags', {}, { signal: cancel.signal }));
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(h.mock.count('GET', '/tags'), 1);
});

/** A client that keeps what it logs, signed in to the mock. */
async function loggingClient() {
  await h.call('list_tags'); // the first login of the mock hands out token-1
  const lines = [];
  const keep = (line) => lines.push(line);
  const logger = { debug: keep, info: keep, warn: keep, error: keep };
  return { client: createOpenproviderClient({ baseUrl: h.mock.url, logger }), lines };
}

test('the details of contacts and customers stay out of the log', async () => {
  const { client, lines } = await loggingClient();
  const person = {
    username: 'jdoe',
    email: 'jdoe@example.com',
    role: 'tech',
    name: { first_name: 'Jane', last_name: 'Doe' },
    phone: { country_code: '+31', area_code: '20', subscriber_number: '5551234' },
    address: { street: 'Mainstreet', number: '1', city: 'Town', zipcode: '1000', country: 'NL' },
  };
  await client.createContact('token-1', person);
  await client.updateContact('token-1', 7, { id: 7, email: person.email });
  await client.createCustomer('token-1', person);
  await client.updateCustomer('token-1', { handle: 'XX000001-XX', email: person.email });
  await client.startEmailVerification('token-1', { handle: 'XX000001-XX', email: person.email });
  await client.restartEmailVerification('token-1', { handle: 'XX000001-XX', email: person.email });
  assert.equal(h.mock.requests.filter((r) => r.body?.email === person.email).length, 6);
  await client.createCsr('token-1', {
    bits: 2048,
    common_name: 'example.com',
    country: 'NL',
    email: person.email,
    locality: 'Town',
    organization: 'Jane Doe',
    signature_hash_algorithm: 'sha2',
    state: 'State',
  });
  assert.ok(lines.length >= 14);
  assert.doesNotMatch(JSON.stringify(lines), /jdoe|Jane|Mainstreet|5551234/);
});

test('registry fields of an order stay out of the log', async () => {
  const { client, lines } = await loggingClient();
  await client.registerDomain('token-1', { ...REGISTER, additional_data: { holder: 'Jane Doe' } });
  assert.equal(h.mock.last().body.additional_data.holder, 'Jane Doe');
  assert.ok(lines.some((l) => l.requestBody?.additional_data === '[REDACTED]'));
  assert.doesNotMatch(JSON.stringify(lines), /Jane/);
});

test('a search for someone is logged without the search terms', async () => {
  const { client, lines } = await loggingClient();
  await client.listCustomers('token-1', { email_pattern: 'jdoe@example.com' });
  assert.equal(h.mock.last().query.get('email_pattern'), 'jdoe@example.com');
  assert.ok(lines.some((l) => l.path === '/customers'));
  assert.doesNotMatch(JSON.stringify(lines), /jdoe/);
});

test('an error about a search does not repeat the search terms', async () => {
  const { client } = await loggingClient();
  h.mock.on('GET /customers', () => ({ body: 'null' }));
  await assert.rejects(client.listCustomers('token-1', { email_pattern: 'jdoe@example.com' }), {
    message: 'Openprovider answered GET /customers with something other than JSON.',
  });
});

test('mail and user passwords are redacted before logging', () => {
  assert.deepEqual(redactSensitive({ smtp_password: 'a', user_password: 'b' }), {
    smtp_password: '[REDACTED]',
    user_password: '[REDACTED]',
  });
});
