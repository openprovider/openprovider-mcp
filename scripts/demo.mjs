/**
 * Walks through a customer journey with the built server, the way an MCP client
 * would run it.
 *
 *   npm run demo              against a simulated Openprovider, changes included
 *   npm run demo -- --live    against the account in OPENPROVIDER_USERNAME and
 *                             OPENPROVIDER_PASSWORD, read-only
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  MOCK_PASSWORD,
  MOCK_USER,
  startMockOpenprovider,
} from '../test/support/mock-openprovider.mjs';

const args = process.argv.slice(2);
const live = args.includes('--live');
const at = args.indexOf('--server');
const serverPath = at >= 0 ? args[at + 1] : 'dist/index.js';
const NAME = 'fresh-bakery';
const domain = { name: NAME, extension: 'com' };

/** Gives the simulated Openprovider a memory, so each step sees the effect of the one before. */
function simulateAccount(mock) {
  const account = { domain: null, records: [] };
  const ok = (data) => ({ body: { code: 0, desc: '', data } });
  mock.on('POST /domains/check', () =>
    ok({
      results: [
        {
          domain: `${NAME}.com`,
          status: account.domain ? 'active' : 'free',
          price: { reseller: { price: 9.1, currency: 'EUR' } },
        },
      ],
    }),
  );
  mock.on('POST /customers', () => ok({ handle: 'FB000123-NL' }));
  mock.on('POST /domains', ({ body }) => {
    account.domain = { id: 5001, status: 'ACT', renewal_date: '2027-12-22 00:00:00', ...body };
    return {
      body: { code: 20001, desc: 'Verification email in progress', data: { id: 5001, status: 'ACT' } },
    };
  });
  mock.on('GET /domains', () =>
    ok({ results: account.domain ? [account.domain] : [], total: account.domain ? 1 : 0 }),
  );
  mock.on('GET /domains/5001', () => ok(account.domain));
  mock.on('POST /domains/5001/renew', () => {
    account.domain.renewal_date = '2028-12-22 00:00:00';
    return ok({ status: 'ACT' });
  });
  mock.on('POST /dns/zones', () => ok({ success: true }));
  mock.on(`PUT /dns/zones/${NAME}.com`, ({ body }) => {
    account.records.push(...(body.records.add ?? []));
    return ok({ success: true });
  });
  mock.on(`GET /dns/zones/${NAME}.com/records`, () =>
    ok({ results: account.records, total: account.records.length }),
  );
}

const mock = live ? null : await startMockOpenprovider();
if (mock) simulateAccount(mock);

const client = new Client({ name: 'openprovider-demo', version: '1.0.0' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: live
      ? {
          OPENPROVIDER_USERNAME: process.env.OPENPROVIDER_USERNAME ?? '',
          OPENPROVIDER_PASSWORD: process.env.OPENPROVIDER_PASSWORD ?? '',
          OPENPROVIDER_BASE_URL:
            process.env.OPENPROVIDER_BASE_URL || process.env.OPENPROVIDER_API_URL || '',
        }
      : {
          OPENPROVIDER_USERNAME: MOCK_USER,
          OPENPROVIDER_PASSWORD: MOCK_PASSWORD,
          OPENPROVIDER_BASE_URL: mock.url,
          OPENPROVIDER_ALLOW_WRITES: 'true',
        },
  }),
);

let failures = 0;
async function step(title, tool, input, expected) {
  const started = performance.now();
  const res = await client.callTool({ name: tool, arguments: input });
  const took = Math.round(performance.now() - started);
  const texts = res.content.map((c) => c.text);
  const good = expected instanceof RegExp ? expected.test(texts.join('\n')) : !res.isError;
  if (!good) failures += 1;
  console.log(`${good ? 'PASS' : 'FAIL'}  ${title}  [${tool}, ${took} ms]`);
  // A live account holds real customer data, so only the size of the answer is printed.
  if (live && !res.isError) console.log(`      ${texts[0].length} characters`);
  else for (const text of texts) console.log(`      ${text.length > 240 ? `${text.slice(0, 240)}...` : text}`);
}

console.log(live ? 'LIVE account, read-only' : 'SIMULATED Openprovider, no real order is placed');
const { tools } = await client.listTools();
console.log(`${tools.length} tools offered\n`);

if (live) {
  await step('Check a name', 'check_domain', { domains: [{ name: 'example', extension: 'com' }] });
  await step('What is due for renewal', 'list_domains', { limit: 5, order_by: { renewal_date: 'asc' } });
  await step('Price of a .com', 'get_domain_price', { domain, operation: 'create' });
  await step('DNS zones', 'list_dns_zones', { limit: 5 });
  await step('Customers', 'list_customers', { limit: 5 });
  await step('SSL products', 'list_ssl_products', { limit: 5 });
  await step('Changes are refused', 'delete_domain', { id: 1 }, /read_only/);
} else {
  await step('Is the name free?', 'check_domain', { domains: [domain] }, /"free"/);
  await step('Create the owner', 'create_customer', {
    email: 'owner@example.com',
    username: 'fresh-bakery',
    name: { first_name: 'Sam', last_name: 'Baker', full_name: 'Sam Baker' },
    address: { street: 'Main Street', number: '1', zipcode: '1011AB', city: 'Amsterdam', country: 'NL' },
    phone: { country_code: '+31', area_code: '20', subscriber_number: '5550100' },
  }, /FB000123-NL/);
  await step('Register it', 'register_domain', { domain, period: 1, owner_handle: 'FB000123-NL' }, /"ACT"[^]*Verification email/);
  await step('Find it back', 'list_domains', { full_name: `${NAME}.com` }, /5001/);
  await step('Create the DNS zone', 'create_dns_zone', { domain, type: 'master' });
  await step('Point www at the web server', 'update_dns_zone', {
    domain,
    records: { add: [{ name: `www.${NAME}.com`, type: 'A', value: '192.0.2.10', ttl: 3600 }] },
  });
  await step('Read the record back', 'list_dns_zone_records', { name: `${NAME}.com` }, /"name":"www"/);
  await step('Renew with a wrong id', 'renew_domain', { id: 1000, period: 1, domain }, /Nothing was changed/);
  await step('Renew the right one', 'renew_domain', { id: 5001, period: 1, domain });
  await step('See the new date', 'get_domain', { id: 5001 }, /2028-12-22/);
  await step('A typo in a field name', 'update_domain', { id: 5001, auto_renew: 'on' }, /auto_renew/);
  mock.on('POST /domains/5001/renew', () => 'drop');
  await step('Connection lost while renewing', 'renew_domain', { id: 5001, period: 1, domain }, /outcome_unknown/);
}

await client.close();
await mock?.close();
console.log(failures ? `\n${failures} step(s) failed` : '\nAll steps passed');
process.exitCode = failures ? 1 : 0;
