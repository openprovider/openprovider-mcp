import { ListNsGroupsArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListNsGroupsTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_ns_groups',
    description:
      'List nameserver groups. Page with limit and offset when total is higher than the number of results.',
    inputSchema: ListNsGroupsArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListNsGroupsArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listNsGroups(token, parsed);
    },
  };
}
