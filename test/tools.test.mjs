import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { TOOL_ANNOTATIONS } from '../build/annotations.js';
import { startHarness } from './support/harness.mjs';
import { sampleArgs } from './support/sample-args.mjs';

// The endpoint of every tool, checked against Openprovider's published API
// description on 22 December 2026.
const ENDPOINTS = {
  check_domain: 'POST /domains/check',
  list_domains: 'GET /domains',
  get_domain: 'GET /domains/1',
  list_contacts: 'GET /contacts',
  get_contact: 'GET /contacts/1',
  register_domain: 'POST /domains',
  update_domain: 'PUT /domains/1',
  create_contact: 'POST /contacts',
  update_contact: 'PUT /contacts/1',
  delete_contact: 'DELETE /contacts/1',
  suggest_domain: 'POST /domains/suggest-name',
  get_domain_authcode: 'GET /domains/1/authcode',
  reset_domain_authcode: 'POST /domains/1000/authcode/reset',
  approve_domain_transfer: 'POST /domains/1000/transfer/approve',
  send_foa1_domain_transfer: 'POST /domains/1/transfer/send-foa1',
  delete_domain: 'DELETE /domains/1000',
  restart_domain_operation: 'POST /domains/1000/last-operation/restart',
  renew_domain: 'POST /domains/1000/renew',
  transfer_domain: 'POST /domains/transfer',
  trade_domain: 'POST /domains/trade',
  restore_domain: 'POST /domains/1000/restore',
  list_dns_zones: 'GET /dns/zones',
  get_dns_zone: 'GET /dns/zones/example',
  list_dns_zone_records: 'GET /dns/zones/example/records',
  list_nameservers: 'GET /dns/nameservers',
  get_nameserver: 'GET /dns/nameservers/example',
  list_ns_groups: 'GET /dns/nameservers/groups',
  get_ns_group: 'GET /dns/nameservers/groups/NL',
  list_dns_templates: 'GET /dns/templates',
  get_dns_template: 'GET /dns/templates/1',
  create_dns_zone: 'POST /dns/zones',
  update_dns_zone: 'PUT /dns/zones/example.com',
  create_nameserver: 'POST /dns/nameservers',
  update_nameserver: 'PUT /dns/nameservers/example',
  create_ns_group: 'POST /dns/nameservers/groups',
  update_ns_group: 'PUT /dns/nameservers/groups/NL',
  create_dns_template: 'POST /dns/templates',
  create_domain_token: 'POST /dns/domain-token',
  delete_dns_zone: 'DELETE /dns/zones/example',
  delete_nameserver: 'DELETE /dns/nameservers/example',
  delete_ns_group: 'DELETE /dns/nameservers/groups/NL',
  delete_dns_template: 'DELETE /dns/templates/1',
  list_tlds: 'GET /tlds',
  get_tld: 'GET /tlds/example',
  get_domain_price: 'GET /domains/prices',
  get_account_balance: 'GET /resellers',
  list_tags: 'GET /tags',
  create_tag: 'POST /tags',
  delete_tag: 'DELETE /tags',
  list_ssl_products: 'GET /ssl/products',
  get_ssl_product: 'GET /ssl/products/1',
  list_ssl_orders: 'GET /ssl/orders',
  get_ssl_order: 'GET /ssl/orders/1',
  get_ssl_approver_emails: 'GET /ssl/approver-emails',
  update_ssl_order: 'PUT /ssl/orders/1',
  update_ssl_approver_email: 'PUT /ssl/orders/1/approver-email',
  resend_ssl_approver_email: 'POST /ssl/orders/1/approver-email/resend',
  create_csr: 'POST /ssl/csr',
  decode_csr: 'POST /ssl/csr/decode',
  create_ssl_otp_token: 'POST /ssl/orders/1/otp-tokens',
  create_ssl_order: 'POST /ssl/orders',
  renew_ssl_order: 'POST /ssl/orders/1/renew',
  reissue_ssl_order: 'POST /ssl/orders/1/reissue',
  cancel_ssl_order: 'POST /ssl/orders/1/cancel',
  list_customers: 'GET /customers',
  get_customer: 'GET /customers/NL',
  create_customer: 'POST /customers',
  update_customer: 'PUT /customers/NL',
  delete_customer: 'DELETE /customers/NL',
  list_email_templates: 'GET /emails',
  create_email_template: 'POST /emails',
  update_email_template: 'PUT /emails/1',
  delete_email_template: 'DELETE /emails/1',
  list_email_verification_domains: 'GET /customers/verifications/emails/domains',
  start_email_verification: 'POST /customers/verifications/emails/start',
  restart_email_verification: 'POST /customers/verifications/emails/restart',
  get_dmarc: 'GET /easydmarcs',
  list_dmarc_subscriptions: 'GET /easydmarcs/list',
  create_dmarc: 'POST /easydmarcs',
  retry_dmarc: 'POST /easydmarcs/1/retry',
  dmarc_sso_login: 'GET /easydmarcs/1/sso',
  delete_dmarc: 'DELETE /easydmarcs/1',
  get_spam_experts_domain: 'GET /spam-expert/domains/NL',
  spam_experts_login_url: 'POST /spam-expert/generate-login-url',
  create_spam_experts_domain: 'POST /spam-expert/domains',
  update_spam_experts_domain: 'PUT /spam-expert/domains/NL',
  delete_spam_experts_domain: 'DELETE /spam-expert/domains/NL',
  list_license_prices: 'GET /licenses',
  list_license_items: 'GET /licenses/items',
  list_plesk_licenses: 'GET /licenses/plesk',
  get_plesk_license: 'GET /licenses/plesk/1',
  get_plesk_key: 'GET /licenses/plesk/key/1',
  create_plesk_license: 'POST /licenses/plesk',
  update_plesk_license: 'PUT /licenses/plesk/1',
  reset_plesk_hwid: 'POST /licenses/hwids/reset/plesk/1',
  delete_plesk_license: 'DELETE /licenses/plesk/1'
};

/** Refuse an id that belongs to another domain than the one named. */
const CHECKS_ID = [
  'delete_domain',
  'renew_domain',
  'reset_domain_authcode',
  'approve_domain_transfer',
  'restart_domain_operation',
  'restore_domain',
];

/** Fields that are accepted but do not reach Openprovider. */
const NOT_SENT = {
  // Used to check that the id belongs to this domain.
  delete_domain: ['domain'],
  restart_email_verification: ['handle'],
  update_ssl_order: ['domain_amount', 'period', 'product_id', 'wildcard_domain_amount'],
};

let h;
before(async () => {
  h = await startHarness();
});
after(() => h.close());

test('every tool reaches its own Openprovider endpoint with all of its fields filled in', async () => {
  const { tools } = await h.client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), Object.keys(ENDPOINTS).sort());
  for (const tool of tools) {
    const args = sampleArgs(tool.inputSchema);
    if (CHECKS_ID.includes(tool.name)) {
      Object.assign(args, { id: 1000, domain: { name: 'example0', extension: 'com' } });
    }
    const result = await h.call(tool.name, args);
    assert.equal(result.failed, false, `${tool.name}: ${result.text}`);
    const { method, path, query, body } = h.mock.last();
    assert.equal(`${method} ${path}`, ENDPOINTS[tool.name], tool.name);
    const inPath = path.split('/');
    const lost = Object.entries(args).filter(
      ([key, value]) =>
        !(key in (body ?? {})) &&
        ![...query.keys()].some((k) => k === key || k.startsWith(`${key}.`)) &&
        !(/^(key_)?id$|handle$|name$|provider$|ns_group$/.test(key) && inPath.includes(String(value))),
    );
    assert.deepEqual(lost.map(([key]) => key).sort(), NOT_SENT[tool.name] ?? [], tool.name);
  }
});

test('read-only mode offers only requests that change nothing', async () => {
  const readOnly = await startHarness({ allowWrites: false });
  const offered = (await readOnly.client.listTools()).tools.map((t) => t.name);
  await readOnly.close();
  const computing = ['POST /domains/check', 'POST /domains/suggest-name', 'POST /ssl/csr/decode'];
  for (const name of offered) {
    assert.ok(ENDPOINTS[name].startsWith('GET ') || computing.includes(ENDPOINTS[name]), name);
  }
  assert.ok(offered.includes('get_domain_authcode'));
  for (const login of ['spam_experts_login_url', 'dmarc_sso_login', 'create_domain_token']) {
    assert.ok(login in ENDPOINTS && !offered.includes(login), login);
  }
});

test('tool listing works for every client and promises no approval step', async () => {
  const { tools } = await h.client.listTools();
  assert.deepEqual(Object.keys(TOOL_ANNOTATIONS).sort(), tools.map((t) => t.name).sort());
  const listing = JSON.stringify(tools);
  assert.doesNotMatch(listing, /\$ref/);
  assert.doesNotMatch(listing, /requires (human )?approval/i);
});

test('list filters are sent the way Openprovider reads them', async () => {
  await h.call('list_ssl_orders', { status: ['ACT', 'REQ'], order_by: { expiration_date: 'asc' } });
  const q = h.mock.last().query;
  assert.deepEqual(q.getAll('status'), ['ACT', 'REQ']);
  assert.equal(q.get('order_by.expiration_date'), 'asc');
  await h.call('get_domain_price', {
    domain: { name: 'example', extension: '.com' },
    operation: 'renew',
  });
  assert.equal(h.mock.last().query.get('domain.extension'), 'com');
});

test('fields the server does not know are refused before anything is sent', async () => {
  const sent = h.mock.requests.length;
  const nested = await h.call('update_dns_zone', {
    domain: { name: 'example', extension: 'com' },
    records: { replace: [] },
  });
  assert.match(nested.text, /records\.replace/);
  const login = await h.call('update_contact', { id: 5, password: 'x' });
  assert.match(login.text, /password/);
  assert.equal(h.mock.requests.length, sent);
});

test('a customer needs no username and a nameserver group needs only names', async () => {
  const customer = {
    email: 'owner@example.com',
    name: { first_name: 'Sam', last_name: 'Baker' },
    address: { street: 'Main Street', number: '1', zipcode: '1011AB', city: 'Amsterdam', country: 'NL' },
    phone: { country_code: '+31', area_code: '20', subscriber_number: '5550100' },
  };
  const group = { ns_group: 'web', name_servers: [{ name: 'ns1.example.com' }, { name: 'ns2.example.com' }] };
  for (const [name, args, path] of [
    ['create_customer', customer, '/customers'],
    ['create_ns_group', group, '/dns/nameservers/groups'],
    ['update_ns_group', group, '/dns/nameservers/groups/web'],
  ]) {
    const result = await h.call(name, args);
    assert.doesNotMatch(result.text, /validation_failed/);
    const last = h.mock.requests.at(-1);
    assert.ok(last.path.endsWith(path), last.path);
    assert.deepEqual(last.body, args);
  }
});

test('updates that change nothing and invalid DNS records are refused', async () => {
  const domain = { name: 'example', extension: 'com' };
  const mx = { type: 'MX', value: 'mail.example.com', ttl: 3600 };
  const refused = [
    ['update_domain', { id: 5 }],
    ['update_dns_zone', { domain, records: { add: [] } }],
    ['update_dns_zone', { domain, records: { add: [mx] } }],
    ['update_dns_zone', { domain, records: { add: [{ ...mx, prio: 10, ttl: 300 }] } }],
    ['create_dns_template', { name: 'web', records: [{ ...mx, prio: 10, ttl: 300 }] }],
    ['create_dns_zone', { domain, type: 'master', records: [{ ...mx, prio: null }] }],
    ['transfer_domain', { domain, owner_handle: 'X', auth_code: 'x', accept_premium_fee: true }],
    ['update_ssl_order', { id: 5, period: 1 }],
    ['update_contact', { id: 5, username: 'new' }],
    ['check_domain', { domains: [{ name: 'example.com', extension: 'com' }] }],
    ['decode_csr', { csr: '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----' }],
  ];
  const sent = h.mock.requests.length;
  for (const [name, args] of refused) {
    const result = await h.call(name, args);
    assert.match(result.text, /validation_failed/, `${name} ${JSON.stringify(args)}`);
  }
  assert.equal(h.mock.requests.length, sent);
});

test('full record names from a listing become relative to the zone', async () => {
  const record = { type: 'A', value: '192.0.2.1', ttl: 3600 };
  await h.call('update_dns_zone', {
    domain: { name: 'example', extension: 'com' },
    records: {
      add: [
        { ...record, name: 'www.example.com' },
        { ...record, name: 'example.com.' },
        { ...record, name: 'notexample.com' },
      ],
    },
  });
  const names = h.mock.last().body.records.add.map((r) => r.name);
  assert.deepEqual(names, ['www', '', 'notexample.com']);
});

test('missing contacts of a transfer or trade default to the owner', async () => {
  for (const tool of ['transfer_domain', 'trade_domain', 'register_domain']) {
    await h.call(tool, {
      domain: { name: 'example', extension: 'nl' },
      owner_handle: 'AB1-NL',
      tech_handle: 'CD2-NL',
      ...(tool === 'register_domain' ? { period: 1 } : {}),
    });
    const { admin_handle, tech_handle, billing_handle } = h.mock.last().body;
    assert.deepEqual([admin_handle, tech_handle, billing_handle], ['AB1-NL', 'CD2-NL', 'AB1-NL'], tool);
  }
});

test('contacts that come from the registry are not replaced by the owner', async () => {
  await h.call('transfer_domain', {
    domain: { name: 'example', extension: 'com' },
    owner_handle: 'AB1-NL',
    import_contacts_from_registry: true,
  });
  assert.equal(h.mock.last().body.admin_handle, undefined);
});

test('secrets and identity numbers stay out of results', async () => {
  const SPAM_FILTER = {
    destinations: [{ hostname: 'mx.a.com', port: 25 }],
    products: { archiving: false, incoming: true, outgoing: false },
  };
  const cases = [
    ['list_domains', {}, null],
    ['register_domain', { domain: { name: 'a', extension: 'com' }, period: 1, owner_handle: 'X' },
      ['POST /domains', { id: 1, auth_code: 'SECRET' }]],
    ['update_domain', { id: 1000, autorenew: 'on' },
      ['PUT /domains/1000', { id: 1000, auth_code: 'SECRET' }]],
    ['renew_domain', { id: 1000, period: 1 },
      ['POST /domains/1000/renew', { id: 1000, auth_code: 'SECRET' }]],
    ['restore_domain', { id: 1000, domain: { name: 'example0', extension: 'com' } },
      ['POST /domains/1000/restore', { id: 1000, auth_code: 'SECRET' }]],
    ['restart_domain_operation', { id: 1000 },
      ['POST /domains/1000/last-operation/restart', { id: 1000, auth_code: 'SECRET' }]],
    ['approve_domain_transfer', { id: 1000, approve: 1 },
      ['POST /domains/1000/transfer/approve', { id: 1000, auth_code: 'SECRET' }]],
    ['send_foa1_domain_transfer', { id: 1000 },
      ['POST /domains/1000/transfer/send-foa1', { id: 1000, auth_code: 'SECRET' }]],
    ['delete_domain', { id: 1000 },
      ['DELETE /domains/1000', { id: 1000, auth_code: 'SECRET' }]],
    ['delete_spam_experts_domain', { domain_name: 'a.com' },
      ['DELETE /spam-expert/domains/a.com', { id: 1, destinations: [{ smtp_password: 'SECRET' }] }]],
    ['create_spam_experts_domain', { domain_name: 'a.com', ...SPAM_FILTER },
      ['POST /spam-expert/domains', { id: 1, destinations: [{ smtp_password: 'SECRET' }] }]],
    ['update_spam_experts_domain', { domain_name: 'a.com', ...SPAM_FILTER },
      ['PUT /spam-expert/domains/a.com', { id: 1, destinations: [{ user_password: 'SECRET' }] }]],
    ['get_spam_experts_domain', { domain_name: 'a.com' },
      ['GET /spam-expert/domains/a.com', { id: 1, destinations: [{ smtp_password: 'SECRET' }] }]],
    ['list_plesk_licenses', {},
      ['GET /licenses/plesk', { results: [{ key_id: 1, activation_code: 'SECRET' }] }]],
    ['list_ssl_orders', {},
      ['GET /ssl/orders', { results: [{ id: 1, certificate: 'SECRET', csr: 'SECRET' }] }]],
    ['get_domain', { id: 7 },
      ['GET /domains/7', { id: 7, auth_code: 'SECRET', additional_data: { customer_uin: 'SECRET' } }]],
    ['list_contacts', {},
      ['GET /contacts', { results: [{ id: 1, secret_key: 'SECRET' }] }]],
    ['get_contact', { id: 7 },
      ['GET /contacts/7', { id: 7, additional_data: { social_security_number: 'SECRET' } }]],
    ['list_customers', {},
      ['GET /customers', { results: [{ handle: 'X', additional_data: { id_number: 'SECRET' } }] }]],
    ['get_customer', { handle: 'X' },
      ['GET /customers/X', { handle: 'X', additional_data: { passport_number: 'SECRET', admin_sing_pass_id: 'SECRET' } }]],
  ];
  for (const [name, args, answer] of cases) {
    if (answer) h.mock.on(answer[0], () => ({ body: { code: 0, data: answer[1] } }));
    const result = await h.call(name, args);
    assert.equal(result.failed, false, name);
    assert.doesNotMatch(result.text, /SECRET/, name);
  }
  const customer = await h.call('get_customer', { handle: 'X' });
  assert.deepEqual(customer.data.hidden_identity_fields, ['passport_number', 'admin_sing_pass_id']);
});

test('the account balance shows only the two amounts and never a missing one', async () => {
  const { data } = await h.call('get_account_balance');
  assert.deepEqual(data, { balance: 150.5, reserved_balance: 12.25 });
  for (const answer of [null, {}, { balance: 150.5 }, { balance: null, reserved_balance: 0 }]) {
    h.mock.on('GET /resellers', () => ({ body: { code: 0, data: answer } }));
    const result = await h.call('get_account_balance');
    assert.match(result.text, /^Error \(upstream_error\).*without the account balance/, JSON.stringify(answer));
  }
  for (const amounts of ['"balance":1e400,"reserved_balance":0', '"balance":0,"reserved_balance":1e400']) {
    h.mock.on('GET /resellers', () => ({ body: `{"code":0,"data":{${amounts}}}` }));
    assert.match((await h.call('get_account_balance')).text, /^Error \(upstream_error\)/, amounts);
  }
  h.mock.on('GET /resellers', () => ({ body: { code: 0, data: { balance: 0, reserved_balance: 0 } } }));
  assert.deepEqual((await h.call('get_account_balance')).data, { balance: 0, reserved_balance: 0 });
});

test('an availability check survives odd rows and never shows an unknown price as free', async () => {
  h.mock.on('POST /domains/check', () => ({
    body: {
      code: 0,
      data: {
        results: [
          { domain: 'a.com', status: 'free', price: { product: { price: null, currency: 'EUR' }, reseller: { price: 8.5, currency: 'USD' } } },
          { domain: 'b.com', status: 'active', price: null, reason: 'in use' },
        ],
      },
    },
  }));
  const { data } = await h.call('check_domain', { domains: [{ name: 'a', extension: 'com' }] });
  assert.deepEqual(data.results, [
    { domain: 'a.com', status: 'free', price: { reseller: { price: 8.5, currency: 'USD' } } },
    { domain: 'b.com', status: 'active', reason: 'in use' },
  ]);
});

/** Calls a tool that has to be refused without anything reaching Openprovider. */
async function refused(name, args) {
  h.mock.reset();
  const result = await h.call(name, args);
  assert.ok(result.failed, `${name} was not refused: ${result.text}`);
  assert.equal(h.mock.requests.length, 0, `${name} sent a request`);
  return result.text;
}

test('a name that would change the path of a request is refused', async () => {
  for (const name of ['.', '..', 'a/b']) {
    assert.match(await refused('delete_nameserver', { name }), /is not a valid name/);
  }
  assert.match(await refused('delete_ns_group', { ns_group: '..' }), /is not a valid name/);
  assert.match(await refused('get_dns_zone', { name: '..' }), /is not a valid name/);
});

test('the name of the group list is not taken for a nameserver', async () => {
  assert.match(await refused('delete_nameserver', { name: 'Groups' }), /name: is not a name server/);
});

test('an oversized CSR is refused', async () => {
  assert.match(await refused('decode_csr', { csr: 'A'.repeat(16_385) }), /^Error \(validation_failed\).*csr: /);
});

test('a list that is too long is reported once, not item by item', async () => {
  const domains = Array.from({ length: 1000 }, () => ({ bad: true }));
  assert.equal(
    await refused('check_domain', { domains }),
    'Error (validation_failed): Invalid arguments — domains: at most 15 items',
  );
});

test('a transfer answer other than 0 or 1 says what to send', async () => {
  assert.match(
    await refused('approve_domain_transfer', { id: 1000, approve: 2 }),
    /approve: send 1 to approve the transfer or 0 to reject it/,
  );
});

test('an id too large to be exact is refused, not rounded', async () => {
  assert.match(await refused('get_domain', { id: '9007199254740993' }), /^Error \(validation_failed\).*id: /);
});
