import { SuggestDomainArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createSuggestDomainTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'suggest_domain',
    description:
      'Suggest domain names. The suggestions may be taken or premium: run check_domain on them before you offer them.',
    inputSchema: SuggestDomainArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = SuggestDomainArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.suggestDomain(token, parsed);
    },
  };
}
