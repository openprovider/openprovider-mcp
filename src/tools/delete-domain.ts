import { DeleteDomainArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createDeleteDomainTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'delete_domain',
    description:
      'Delete a domain. Getting it back costs a restore fee, if it is possible at all. Pass domain as well, so a wrong id is refused. Runs immediately: confirm with the user first.',
    inputSchema: DeleteDomainArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = DeleteDomainArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.deleteDomain(token, parsed);
    },
  };
}
