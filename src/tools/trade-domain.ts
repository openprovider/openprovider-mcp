import { TradeDomainArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import { CONFIRM_FIRST } from './wording.js';

export function createTradeDomainTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'trade_domain',
    description: `Change the owner of a domain, for extensions that require a trade. Billable. gTLDs such as .com answer code 321: use update_domain with a new owner_handle for those. .nl goes through the registry. Contacts default to the owner. Give period if the registry asks for it. ${CONFIRM_FIRST}`,
    inputSchema: TradeDomainArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = TradeDomainArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      // Several ccTLD registries reject the request without the full set of handles.
      return deps.client.tradeDomain(token, {
        ...parsed,
        admin_handle: parsed.admin_handle ?? parsed.owner_handle,
        tech_handle: parsed.tech_handle ?? parsed.owner_handle,
        billing_handle: parsed.billing_handle ?? parsed.owner_handle,
      });
    },
  };
}
