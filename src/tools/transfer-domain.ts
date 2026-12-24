import { TransferDomainArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';
import { CONFIRM_FIRST } from './wording.js';

export function createTransferDomainTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'transfer_domain',
    description: `Transfer a domain to this account. Billable. Confirm the nameservers with the user: pass name_servers, ns_group or import_nameservers_from_registry, or a live site can go down. Contacts default to the owner. Only status ACT means it is complete. ${CONFIRM_FIRST}`,
    inputSchema: TransferDomainArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = TransferDomainArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      // Several ccTLD registries reject the request without the full set of handles.
      // Contacts that come from the registry must not be replaced by the owner.
      const fallback = parsed.import_contacts_from_registry ? undefined : parsed.owner_handle;
      return deps.client.transferDomain(token, {
        ...parsed,
        admin_handle: parsed.admin_handle ?? fallback,
        tech_handle: parsed.tech_handle ?? fallback,
        billing_handle: parsed.billing_handle ?? fallback,
      });
    },
  };
}
