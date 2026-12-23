/**
 * In-process stand-in for the Openprovider API, used by the tests and the
 * benchmark. It records every request and answers with an Openprovider-shaped
 * envelope, so the real server, client and token manager run unmodified against
 * it and no test can touch a live account.
 */
import { createServer } from 'node:http';
import { once } from 'node:events';

export const MOCK_USER = 'mock-user';
export const MOCK_PASSWORD = 'mock-password';

const domainRow = (i) => ({
  id: 1000 + i,
  domain: { name: `example${i}`, extension: 'com' },
  status: 'ACT',
  autorenew: 'on',
  expiration_date: '2027-06-01 00:00:00',
  owner_handle: 'XX000001-XX',
  name_servers: [{ name: 'ns1.openprovider.nl' }, { name: 'ns2.openprovider.be' }],
  auth_code: `SECRET-AUTH-${i}`,
  additional_data: { internal_auth_code: `SECRET-INTERNAL-${i}` },
});

function defaultData(req) {
  if (req.path === '/domains/check') {
    return {
      results: req.body.domains.map((d) => ({
        domain: `${d.name}.${d.extension}`,
        status: 'free',
        price: { product: { price: 9.99, currency: 'EUR' } },
      })),
    };
  }
  if (req.method === 'GET' && req.path === '/domains') {
    const limit = Number(req.query.get('limit') ?? 100);
    return { results: Array.from({ length: limit }, (_, i) => domainRow(i)), total: 2500 };
  }
  if (req.method === 'GET' && req.path === '/resellers') {
    return { id: 1, balance: 150.5, reserved_balance: 12.25, email: 'SECRET@example.com', address: { city: 'SECRET' } };
  }
  const domainId = /^\/domains\/(\d+)$/.exec(req.path)?.[1];
  if (req.method === 'GET' && domainId) return domainRow(Number(domainId) - 1000);
  return { ok: true };
}

export async function startMockOpenprovider({ latencyMs = 0 } = {}) {
  const requests = [];
  const overrides = new Map();
  let issued = 0;
  let validToken = null;

  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://mock');
    const seen = {
      method: req.method,
      path: url.pathname,
      query: url.searchParams,
      headers: req.headers,
      body: raw ? JSON.parse(raw) : undefined,
      disconnected: () => req.socket.destroyed,
    };
    requests.push(seen);
    if (latencyMs) await new Promise((r) => setTimeout(r, latencyMs));

    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
    };

    const override = overrides.get(`${req.method} ${url.pathname}`);
    if (override) {
      const answer = await override(seen, count(req.method, url.pathname));
      if (answer === 'hang') return;
      if (answer === 'drop') return void req.socket.destroy();
      if (answer) return send(answer.status ?? 200, answer.body, answer.headers);
    }
    if (url.pathname === '/auth/login') {
      if (seen.body?.username !== MOCK_USER || seen.body?.password !== MOCK_PASSWORD) {
        return send(500, { code: 196, desc: 'Authentication/Authorization Failed' });
      }
      validToken = `token-${++issued}`;
      return send(200, { code: 0, data: { token: validToken, reseller_id: 1 } });
    }
    if (!validToken || req.headers.authorization !== `Bearer ${validToken}`) {
      return send(401, { code: 196, desc: 'Authentication/Authorization Failed' });
    }
    return send(200, { code: 0, desc: '', data: defaultData(seen) });
  });

  const count = (method, path) =>
    requests.filter((r) => r.method === method && r.path === path).length;

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    count,
    last: () => requests[requests.length - 1],
    /** Answer `METHOD /path` with fn(request, nth) -> {status, body, headers} | 'hang' | 'drop' | undefined (default). */
    on: (route, fn) => overrides.set(route, fn),
    /** Make the current token stop working, as Openprovider does when it expires. */
    expireToken: () => {
      validToken = null;
    },
    reset: () => {
      requests.length = 0;
      overrides.clear();
    },
    close: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, 'close');
    },
  };
}
