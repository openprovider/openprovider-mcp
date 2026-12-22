import { UpdateDnsZoneArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createUpdateDnsZoneTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'update_dns_zone',
    description:
      'Add, update or remove DNS records, or change zone settings. Use records.update to change a record. Records to remove or update must match the stored name, type, value and ttl, so read them with list_dns_zone_records first.',
    inputSchema: UpdateDnsZoneArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = UpdateDnsZoneArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.updateDnsZone(token, parsed);
    },
  };
}
