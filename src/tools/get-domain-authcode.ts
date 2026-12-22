import { GetAuthcodeArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createGetDomainAuthcodeTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'get_domain_authcode',
    description:
      'Get the transfer code of a domain. Anyone with it can move the domain away: fetch it only when the user asks for it. Error 1540 means the domain is locked: unlock it with update_domain is_locked false.',
    inputSchema: GetAuthcodeArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = GetAuthcodeArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.getDomainAuthcode(token, parsed);
    },
  };
}
