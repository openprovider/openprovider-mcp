import { CreateSslOrderArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import { WHEN_IT_RUNS } from './wording.js';

export function createCreateSslOrderTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'create_ssl_order',
    description: `Order an SSL certificate. Billable. Confirm product, period, price and host names with the user first. ${WHEN_IT_RUNS}`,
    inputSchema: CreateSslOrderArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = CreateSslOrderArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.createSslOrder(token, parsed);
    },
  };
}
