import { ListLicensesArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createListLicensePricesTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'list_license_prices',
    description:
      'List the licenses this account has, for all products. Despite the name it returns no prices: Openprovider has no price list for licenses in its API.',
    inputSchema: ListLicensesArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = ListLicensesArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.listLicensePrices(token, parsed);
    },
  };
}
