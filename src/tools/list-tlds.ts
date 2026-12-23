import { ListTldsArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListTldsTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_tlds',
    description:
      'List the extensions Openprovider offers, 100 unless you set a limit. Use name_pattern or only_names to narrow it down.',
    inputSchema: ListTldsArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListTldsArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listTlds(token, parsed);
    },
  };
}
