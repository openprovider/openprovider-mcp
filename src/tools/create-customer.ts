import { CreateCustomerArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createCreateCustomerTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'create_customer',
    description:
      'Create a customer. Its handle is what register_domain and the other domain tools take as owner_handle.',
    inputSchema: CreateCustomerArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = CreateCustomerArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.createCustomer(token, parsed);
    },
  };
}
