/**
 * Connects to the server over stdio and checks one domain name. Read-only.
 *
 *   npm install && npm run build
 *   OPENPROVIDER_USERNAME=... OPENPROVIDER_PASSWORD=... node examples/check-domain.mjs example.com
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [name, ...rest] = (process.argv[2] ?? 'example.com').split('.');

const client = new Client({ name: 'check-domain-example', version: '1.0.0' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ['dist/index.js'],
    env: {
      OPENPROVIDER_USERNAME: process.env.OPENPROVIDER_USERNAME ?? '',
      OPENPROVIDER_PASSWORD: process.env.OPENPROVIDER_PASSWORD ?? '',
      OPENPROVIDER_BASE_URL:
        process.env.OPENPROVIDER_BASE_URL || process.env.OPENPROVIDER_API_URL || '',
    },
  }),
);
const result = await client.callTool({
  name: 'check_domain',
  arguments: { domains: [{ name, extension: rest.join('.') }] },
});
console.log(result.content.map((c) => c.text).join('\n'));
await client.close();
