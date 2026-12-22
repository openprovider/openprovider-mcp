import { ListNameserversArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListNameserversTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_nameservers',
    description:
      'List nameservers. Page with limit and offset when total is higher than the number of results.',
    inputSchema: ListNameserversArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListNameserversArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listNameservers(token, parsed);
    },
  };
}
