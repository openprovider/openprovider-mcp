import { CreateContactArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import { redactContactPii } from '../openprovider/redact.js';

export function createCreateContactTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'create_contact',
    description:
      'Create a tech or billing contact. A contact is a user of this reseller account, not a domain owner: for an owner_handle use create_customer.',
    inputSchema: CreateContactArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = CreateContactArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return redactContactPii(await deps.client.createContact(token, parsed));
    },
  };
}
