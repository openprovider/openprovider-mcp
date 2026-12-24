import { DeleteDnsZoneArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import { CONFIRM_FIRST } from './wording.js';

export function createDeleteDnsZoneTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'delete_dns_zone',
    description: `Delete a DNS zone and all its records. The domain stops resolving if it uses this zone. ${CONFIRM_FIRST}`,
    inputSchema: DeleteDnsZoneArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = DeleteDnsZoneArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.deleteDnsZone(token, parsed);
    },
  };
}
