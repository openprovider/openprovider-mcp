import { ListEmailVerificationDomainsArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListEmailVerificationDomainsTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_email_verification_domains',
    description:
      'List the owner email verifications per domain, with status, deadline and whether the domain is suspended for it.',
    inputSchema: ListEmailVerificationDomainsArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListEmailVerificationDomainsArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listEmailVerificationDomains(token, parsed);
    },
  };
}
