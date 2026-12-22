import { ListDnsZonesArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListDnsZonesTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_dns_zones',
    description:
      'List DNS zones. Page with limit and offset when total is higher than the number of results.',
    inputSchema: ListDnsZonesArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListDnsZonesArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listDnsZones(token, parsed);
    },
  };
}
