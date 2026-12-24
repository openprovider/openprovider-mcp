import { RestoreDomainArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createRestoreDomainTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'restore_domain',
    description:
      'Restore a deleted domain. Billable, often far more than a renewal: check get_domain_price with operation restore. Runs immediately: confirm with the user first.',
    inputSchema: RestoreDomainArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = RestoreDomainArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.restoreDomain(token, parsed);
    },
  };
}
