import { DeleteContactArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import { CONFIRM_FIRST } from './wording.js';

export function createDeleteContactTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'delete_contact',
    description: `Delete a contact. A contact is also a login of this account, so a colleague or this server can lose access: ask the user to check in the Openprovider control panel that nobody signs in with it. ${CONFIRM_FIRST}`,
    inputSchema: DeleteContactArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = DeleteContactArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.deleteContact(token, parsed.id);
    },
  };
}
