import { DeleteContactArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createDeleteContactTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'delete_contact',
    description:
      'Delete a contact. A contact is also a login of this account, so a colleague or this server can lose access: check is_active, api_access_enabled and last_login_at in get_contact. Runs immediately: confirm with the user first.',
    inputSchema: DeleteContactArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = DeleteContactArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.deleteContact(token, parsed.id);
    },
  };
}
