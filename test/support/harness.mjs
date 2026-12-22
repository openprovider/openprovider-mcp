import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../../build/server.js';
import { MOCK_PASSWORD, MOCK_USER, startMockOpenprovider } from './mock-openprovider.mjs';

/** A real MCP client talking to the real server, with Openprovider replaced by the mock. */
export async function startHarness(config = {}) {
  const mock = await startMockOpenprovider();
  const { server, drain } = createServer({
    username: MOCK_USER,
    password: MOCK_PASSWORD,
    baseUrl: mock.url,
    allowWrites: true,
    ...config,
  });
  const client = new Client({ name: 'test', version: '0' });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(far), client.connect(near)]);
  return {
    mock,
    client,
    drain,
    /** Calls a tool and returns its texts, plus the parsed result when it succeeded. */
    async call(name, args = {}, options) {
      const res = await client.callTool({ name, arguments: args }, undefined, options);
      const [text, note] = res.content.map((c) => c.text);
      return { failed: res.isError === true, text, note, data: res.isError ? undefined : JSON.parse(text) };
    },
    async close() {
      await client.close();
      await mock.close();
    },
  };
}
