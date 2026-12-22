import { ListEmailTemplatesArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListEmailTemplatesTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_email_templates',
    description: 'List email templates.',
    inputSchema: ListEmailTemplatesArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListEmailTemplatesArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listEmailTemplates(token, parsed);
    },
  };
}
