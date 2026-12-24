import { ListDnsTemplatesArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListDnsTemplatesTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_dns_templates',
    description:
      'List DNS templates. Page with limit and offset when total is higher than the number of results.',
    inputSchema: ListDnsTemplatesArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListDnsTemplatesArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listDnsTemplates(token, parsed);
    },
  };
}
