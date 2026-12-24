import { GetDnsZoneArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createGetDnsZoneTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'get_dns_zone',
    description:
      'Get a DNS zone. Records are only included with with_records: true. Otherwise use list_dns_zone_records.',
    inputSchema: GetDnsZoneArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = GetDnsZoneArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.getDnsZone(token, parsed);
    },
  };
}
