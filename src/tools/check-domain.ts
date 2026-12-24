import { CheckDomainArgs, type CheckDomainResult } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import type { ZodTypeAny } from 'zod';

export interface CheckDomainDeps {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}

export function createCheckDomainTool(deps: CheckDomainDeps): {
  name: 'check_domain';
  description: string;
  inputSchema: ZodTypeAny;
  handler: (args: unknown, principal: Principal) => Promise<CheckDomainResult>;
} {
  return {
    name: 'check_domain',
    description:
      'Check whether up to 15 domains can be registered, with prices. price.reseller is what this account pays, price.product the price in the product currency. A premium name costs premium.price instead. A price that is missing is unknown, not free.',
    inputSchema: CheckDomainArgs,
    handler: async (args, principal) => {
      const parsed = CheckDomainArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.checkDomain(token, parsed);
    },
  };
}
