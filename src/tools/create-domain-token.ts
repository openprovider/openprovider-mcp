import { CreateDomainTokenArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createCreateDomainTokenTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'create_domain_token',
    description:
      'Create a link, valid for about ten minutes, that lets anyone who has it edit the DNS records of one domain. Share it only with the person who needs it. It is not a proof of ownership.',
    inputSchema: CreateDomainTokenArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = CreateDomainTokenArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.createDomainToken(token, parsed);
    },
  };
}
