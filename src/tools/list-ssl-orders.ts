import { ListSslOrdersArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListSslOrdersTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_ssl_orders',
    description:
      'List SSL orders, without the certificate texts: get_ssl_order returns those. show_expiring limits it to the next 30 days.',
    inputSchema: ListSslOrdersArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListSslOrdersArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listSslOrders(token, parsed);
    },
  };
}
