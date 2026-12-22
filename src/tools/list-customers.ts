import { ListCustomersArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import { redactContactPii } from '../openprovider/redact.js';

export function createListCustomersTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_customers',
    description:
      'List or search customers. Their handle is the owner_handle of a domain. Compare the number of results with total, and page with offset for the rest.',
    inputSchema: ListCustomersArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListCustomersArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      const raw = await deps.client.listCustomers(token, parsed);
      return redactContactPii(raw);
    },
  };
}
