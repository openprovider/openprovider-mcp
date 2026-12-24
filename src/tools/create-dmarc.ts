import { CreateDmarcArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import { CONFIRM_FIRST } from './wording.js';

export function createCreateDmarcTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'create_dmarc',
    description: `Order an EasyDMARC subscription for a domain. Billable. ${CONFIRM_FIRST} The result holds a CNAME (record_host, record_value) that must exist in the DNS of the domain. Check progress with get_dmarc.`,
    inputSchema: CreateDmarcArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = CreateDmarcArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.createDmarc(token, parsed);
    },
  };
}
