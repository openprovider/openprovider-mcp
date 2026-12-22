import { UpdateDomainArgs } from '../openprovider/types.js';
import type { OpenproviderClient } from '../openprovider/client.js';
import type { OpenproviderTokenManager } from '../openprovider/token-manager.js';
import type { Principal } from '../auth/principal.js';

export function createUpdateDomainTool(deps: {
  client: OpenproviderClient;
  tokenManager: OpenproviderTokenManager;
}) {
  return {
    name: 'update_domain',
    description:
      'Update a domain: contacts, nameservers, autorenew, transfer lock, DNSSEC and WHOIS privacy. A new owner_handle changes the owner of gTLDs such as .com: Openprovider emails both owners for approval and the domain gets a 60-day transfer lock. Before you change nameservers, check whether DNSSEC is on: turn it off or send the new dnssec_keys, or the domain stops resolving.',
    inputSchema: UpdateDomainArgs,
    handler: async (args: unknown, principal: Principal): Promise<unknown> => {
      const parsed = UpdateDomainArgs.parse(args);
      const token = await deps.tokenManager.getToken(principal.tenantId);
      return deps.client.updateDomain(token, parsed.id, parsed);
    },
  };
}
