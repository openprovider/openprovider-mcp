import { ListDmarcArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListDmarcSubscriptionsTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_dmarc_subscriptions',
    description:
      'List EasyDMARC subscriptions. Page with limit and offset when total is higher than the number of results.',
    inputSchema: ListDmarcArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListDmarcArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listDmarcSubscriptions(token, parsed);
    },
  };
}
