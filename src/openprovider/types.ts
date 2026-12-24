import { z } from 'zod';

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

/** Takes a number or a numeric string. z.coerce would also turn true into 1 and null into 0. */
const numeric = (schema: z.ZodNumber) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() ? Number(v) : v), schema);
const Id = numeric(z.number().int().positive());
const Autorenew = z
  .enum(['on', 'off', 'default'])
  .describe('default follows the renewal setting of the account');

/** The two halves of a domain name, as Openprovider wants them. */
const DomainRef = z
  .object({
    name: z.string().min(1).describe('Name without the extension: "example" for example.co.uk'),
    extension: z
      .string()
      .min(1)
      .describe('Extension without a leading dot: "co.uk"')
      .transform((e) => e.replace(/^\./, '')),
  })
  .refine((d) => !d.name.toLowerCase().endsWith(`.${d.extension.toLowerCase()}`), {
    message: 'name must not include the extension',
    path: ['name'],
  });

const NameServer = z.object({
  name: z.string().min(1),
  ip: z.string().optional(),
  ip6: z.string().optional(),
  seq_nr: numeric(z.number().int().nonnegative()).optional(),
});

const DnssecKey = z.object({
  alg: numeric(z.number().int()),
  flags: numeric(z.number().int()),
  protocol: numeric(z.number().int()),
  pub_key: z.string().min(1),
});

const TldData = z
  .record(z.string(), z.unknown())
  .describe('Registry fields that some extensions require, for example the .it declarations');

const PremiumFee = numeric(z.number().positive()).describe(
  'Premium fee to accept, as an exact amount. The user must agree to the amount first',
);

const page = {
  limit: numeric(z.number().int().min(1).max(500)).optional(),
  offset: numeric(z.number().int().min(0)).optional(),
};
const SortOrder = z.enum(['asc', 'desc']);

/** Refuses an update that names a record but changes nothing in it. */
function changesSomething(
  key: string,
  withoutEffect: string[] = [],
): [(args: object) => boolean, string] {
  const ignored = [key, ...withoutEffect];
  return [
    (args) => Object.entries(args).some(([k, v]) => !ignored.includes(k) && v !== undefined),
    `nothing to change: give at least one field besides ${key}`,
  ];
}

export const CheckDomainArgs = z.object({
  domains: z
    .array(DomainRef)
    .min(1)
    // Openprovider's /domains/check rejects batches >15 with a 500.
    // Empirically: 15 OK, 20+ → upstream_500. Keep callers below the limit.
    .max(15),
  with_price: z.boolean().default(true),
});
export type CheckDomainArgs = z.infer<typeof CheckDomainArgs>;

const Amount = z.object({ price: numeric(z.number()), currency: z.string() });

/** One row of an availability check. Prices are left out when Openprovider sends none. */
export interface DomainCheck {
  domain: string;
  status: string;
  is_premium?: boolean;
  reason?: string;
  price?: { product?: z.infer<typeof Amount>; reseller?: z.infer<typeof Amount> };
  premium?: unknown;
}
export interface CheckDomainResult {
  results: DomainCheck[];
}

/** An amount only when it is really there: a null price must never read as free. */
function readAmount(value: unknown): z.infer<typeof Amount> | undefined {
  const price = (value as { price?: unknown } | null | undefined)?.price;
  if (price === null || price === undefined || price === '') return undefined;
  const parsed = Amount.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Reads each row on its own, so one odd row does not lose the other fourteen. */
export function readCheckDomainResult(data: unknown): CheckDomainResult {
  const rows = (data as { results?: unknown } | null)?.results;
  if (!Array.isArray(rows)) throw new Error('Openprovider sent no availability results.');
  return {
    results: rows.map((row: Record<string, unknown> | null) => {
      const price = row?.price as { product?: unknown; reseller?: unknown } | null | undefined;
      const product = readAmount(price?.product);
      const reseller = readAmount(price?.reseller);
      return {
        domain: String(row?.domain ?? 'unknown'),
        status: typeof row?.status === 'string' ? row.status : 'unknown',
        ...(typeof row?.is_premium === 'boolean' ? { is_premium: row.is_premium } : {}),
        ...(row?.reason ? { reason: String(row.reason) } : {}),
        ...(product || reseller
          ? { price: { ...(product ? { product } : {}), ...(reseller ? { reseller } : {}) } }
          : {}),
        ...(row?.premium ? { premium: row.premium } : {}),
      };
    }),
  };
}

export const ListDomainsArgs = z.object({
  limit: numeric(z.number().int().min(1).max(500)).default(100),
  offset: numeric(z.number().int().min(0)).default(0),
  status: z.string().optional().describe('For example ACT (active), REQ (requested), FAI (failed)'),
  full_name: z
    .string()
    .optional()
    .describe('Exact domain name. Use this to find the id of a domain'),
  domain_name_pattern: z.string().optional().describe('Name without extension, * is a wildcard'),
  extension: z.string().optional(),
  contact_handle: z.string().optional(),
  order_by: z.object({ renewal_date: SortOrder }).optional(),
});
export type ListDomainsArgs = z.infer<typeof ListDomainsArgs>;

export const GetDomainArgs = z.object({
  id: Id,
  with_verification_email: z
    .boolean()
    .optional()
    .describe('Adds whether the owner verified their email'),
  with_registry_statuses: z.boolean().optional().describe('Adds registry holds and locks'),
  with_abuse_details: z.boolean().optional(),
});
export type GetDomainArgs = z.infer<typeof GetDomainArgs>;

export const ListContactsArgs = z.object({
  limit: numeric(z.number().int().min(1).max(500)).default(100),
  offset: numeric(z.number().int().min(0)).default(0),
});
export type ListContactsArgs = z.infer<typeof ListContactsArgs>;

export const GetContactArgs = z.object({ id: Id });
export type GetContactArgs = z.infer<typeof GetContactArgs>;

export const DeleteContactArgs = z.object({ id: Id });

// Openprovider list/get responses wrap the payload in { data: ... }; we pass the
// inner `data` through as unknown-shaped JSON. The MCP client gets the raw shape;
// strict per-field schemas are deferred until Openprovider publishes an OpenAPI doc.
export const PassthroughResult = z.unknown();
export type PassthroughResult = unknown;

// ---------------------------------------------------------------------------
// Write-arg schemas — strict, no mutation (Phase 5)
// ---------------------------------------------------------------------------

const OwnerHandle = z
  .string()
  .min(1)
  .describe('Customer handle from list_customers or create_customer, not a contact id');

export const RegisterDomainArgs = z.object({
  domain: DomainRef,
  period: numeric(z.number().int().min(1).max(10)).describe('Years'),
  owner_handle: OwnerHandle,
  admin_handle: z.string().optional(),
  tech_handle: z.string().optional(),
  billing_handle: z.string().optional(),
  name_servers: z.array(NameServer).optional(),
  ns_group: z.string().optional(),
  ns_template_name: z.string().optional().describe('DNS template for the zone'),
  is_private_whois_enabled: z.boolean().optional(),
  is_dnssec_enabled: z.boolean().optional(),
  dnssec_keys: z.array(DnssecKey).optional(),
  autorenew: Autorenew.optional(),
  accept_premium_fee: PremiumFee.optional(),
  additional_data: TldData.optional(),
  application_mode: z.string().optional(),
  use_domicile: z.boolean().optional(),
});
export type RegisterDomainArgs = z.infer<typeof RegisterDomainArgs>;

export const UpdateDomainArgs = z
  .object({
    id: Id,
    // For gTLDs changing owner_handle here is how the owner is changed:
    // Openprovider does not offer trade for them (code 321).
    owner_handle: OwnerHandle.optional(),
    admin_handle: z.string().min(1).optional(),
    tech_handle: z.string().min(1).optional(),
    billing_handle: z.string().min(1).optional(),
    name_servers: z.array(NameServer).optional().describe('Send the complete new list'),
    ns_group: z.string().optional(),
    ns_template_name: z.string().optional(),
    is_private_whois_enabled: z.boolean().optional(),
    is_dnssec_enabled: z.boolean().optional(),
    dnssec_keys: z.array(DnssecKey).optional(),
    is_locked: z.boolean().optional().describe('Transfer lock. False allows a transfer away'),
    autorenew: Autorenew.optional(),
    accept_update_fee: numeric(z.number().positive())
      .optional()
      .describe('Fee to accept when Openprovider answers 28021. The user must agree first'),
    additional_data: TldData.optional(),
  })
  .refine(...changesSomething('id'));
export type UpdateDomainArgs = z.infer<typeof UpdateDomainArgs>;

const ContactName = z.object({
  first_name: z.string().min(1),
  last_name: z.string().min(1),
  full_name: z.string().optional(),
  initials: z.string().optional(),
  prefix: z.string().optional(),
});
const ContactPhone = z.object({
  country_code: z.string().min(1),
  subscriber_number: z.string().min(1),
  area_code: z.string().optional(),
});
const ContactAddress = z.object({
  street: z.string().min(1),
  number: z.string().min(1),
  city: z.string().min(1),
  zipcode: z.string().min(1),
  country: z.string().length(2),
  state: z.string().optional(),
  suffix: z.string().optional(),
});

const ContactAdditionalData = z.object({
  birth_city: z.string().optional(),
  birth_date: z.string().optional(),
  social_security_number: z.string().optional(),
});

// Login and API-access fields (password, api_access_enabled, auth_type, the IP
// lists) are left out on purpose. A contact is also an account user, and a
// prompt must not be able to create a login or open up API access.
const ContactBody = z.object({
  name: ContactName,
  phone: ContactPhone,
  address: ContactAddress,
  // Openprovider's contact create endpoint requires username + email
  // (see PostMan/OP Rest API collection).
  username: z.string().min(1),
  email: z.string().email(),
  // Openprovider REQUIRES a role on create — omitting it is rejected upstream
  // as `{"code":170,"desc":"Empty type field!"}` (the server's internal name
  // for this field is `type`). Only `tech` and `billing` are valid for the
  // /contacts endpoint; `owner`/`admin` are rejected as "Invalid customer
  // type". Verified live against the Openprovider API 2026-06-23.
  role: z.enum(['tech', 'billing']),
  company_name: z.string().optional(),
  vat: z.string().optional(),
  gender: z.enum(['M', 'F']).optional().describe('Accepted for older calls, has no effect'),
  comments: z.string().optional(),
  is_active: z.boolean().optional().describe('false blocks this account user'),
  locale: z.string().optional(),
  inn: z.string().optional(),
  kpp: z.string().optional(),
  additional_data: ContactAdditionalData.optional(),
});
export const CreateContactArgs = ContactBody;
export type CreateContactArgs = z.infer<typeof CreateContactArgs>;

export const UpdateContactArgs = z
  .object({ id: Id })
  // The username is fixed at creation, and Openprovider's contacts have no gender.
  .merge(ContactBody.omit({ username: true, gender: true }).partial())
  .refine(...changesSomething('id'));
export type UpdateContactArgs = z.infer<typeof UpdateContactArgs>;

// ---------------------------------------------------------------------------
// Domain-lifecycle schemas — batch 1 (Phase enterprise)
// ---------------------------------------------------------------------------

export const DomainIdArg = z.object({ id: Id });
export type DomainIdArg = z.infer<typeof DomainIdArg>;

const CheckedDomain = DomainRef.describe(
  'The domain you mean. When given, the call is refused if the id belongs to another domain',
);

export const DeleteDomainArgs = z.object({ id: Id, domain: CheckedDomain.optional() });
export type DeleteDomainArgs = z.infer<typeof DeleteDomainArgs>;

const AuthCodeType = z
  .enum(['external', 'internal'])
  .describe('external (default), or internal for a move between two Openprovider accounts');
const AuthCodeSending = z
  .string()
  .describe(
    'Only for .ru and .xn--p1ai: sms, email or letter. Needs OPENPROVIDER_ALLOW_WRITES=true',
  );

export const GetAuthcodeArgs = z.object({
  id: Id,
  auth_code_type: AuthCodeType.optional(),
  sending_type: AuthCodeSending.optional(),
});
export type GetAuthcodeArgs = z.infer<typeof GetAuthcodeArgs>;

export const SuggestDomainArgs = z.object({
  name: z.string().min(1),
  tlds: z.array(z.string()).optional(),
  language: z
    .enum([
      'eng',
      'dut',
      'fre',
      'ger',
      'hin',
      'ind',
      'ita',
      'jpn',
      'kor',
      'chi',
      'por',
      'spa',
      'tur',
      'vie',
    ])
    .optional(),
  limit: numeric(z.number().int().positive().max(100)).optional(),
  provider: z.string().optional(),
  sensitive: z.boolean().optional().describe('true leaves out offensive suggestions'),
});
export type SuggestDomainArgs = z.infer<typeof SuggestDomainArgs>;

export const ResetAuthcodeArgs = z.object({
  id: Id,
  domain: CheckedDomain.optional(),
  // "registry" was this server's own name for the external code.
  auth_code_type: z.preprocess((v) => (v === 'registry' ? 'external' : v), AuthCodeType.optional()),
  sending_type: AuthCodeSending.optional(),
});
export type ResetAuthcodeArgs = z.infer<typeof ResetAuthcodeArgs>;

export const ApproveTransferArgs = z.object({
  id: Id,
  approve: z
    .literal([0, 1], { error: 'send 1 to approve the transfer or 0 to reject it' })
    .describe('1 approves the transfer, 0 rejects it'),
  auth_code: z.string().optional(),
  domain: CheckedDomain.optional(),
  registrar_tag: z.string().optional().describe('Required for .uk'),
});
export type ApproveTransferArgs = z.infer<typeof ApproveTransferArgs>;

export const RenewDomainArgs = z.object({
  id: Id,
  period: numeric(z.number().int().min(1).max(10)).describe('Years'),
  domain: CheckedDomain.optional(),
});
export type RenewDomainArgs = z.infer<typeof RenewDomainArgs>;

const OptionalAuthCode = z
  .string()
  .min(1)
  .optional()
  .describe('Most extensions need it. Never invent one: ask the user');

export const TransferDomainArgs = z
  .object({
    domain: DomainRef,
    auth_code: OptionalAuthCode,
    owner_handle: OwnerHandle.optional(),
    admin_handle: z.string().optional(),
    tech_handle: z.string().optional(),
    billing_handle: z.string().optional(),
    import_contacts_from_registry: z
      .boolean()
      .optional()
      .describe('Keep the current contacts. The handles can then be left out'),
    name_servers: z.array(NameServer).optional(),
    ns_group: z.string().optional(),
    ns_template_name: z.string().optional(),
    import_nameservers_from_registry: z
      .boolean()
      .optional()
      .describe('Keep the current nameservers, so a live site stays up'),
    autorenew: Autorenew.optional(),
    is_private_whois_enabled: z.boolean().optional(),
    is_dnssec_enabled: z.boolean().optional(),
    dnssec_keys: z.array(DnssecKey).optional(),
    accept_premium_fee: PremiumFee.optional(),
    accept_quarantine_fee: z
      .boolean()
      .optional()
      .describe('Accept the special price of a domain in quarantine. The user must agree first'),
    additional_data: TldData.optional(),
    use_domicile: z.boolean().optional(),
  })
  .refine((a) => a.owner_handle !== undefined || a.import_contacts_from_registry === true, {
    message: 'required unless import_contacts_from_registry is true',
    path: ['owner_handle'],
  });
export type TransferDomainArgs = z.infer<typeof TransferDomainArgs>;

export const TradeDomainArgs = z.object({
  domain: DomainRef,
  auth_code: OptionalAuthCode,
  owner_handle: OwnerHandle,
  admin_handle: z.string().optional(),
  tech_handle: z.string().optional(),
  billing_handle: z.string().optional(),
  ns_group: z.string().optional(),
  name_servers: z.array(NameServer).optional(),
  // Some extensions renew the domain as part of the trade.
  period: numeric(z.number().int().min(1).max(10)).optional().describe('Years'),
  autorenew: Autorenew.optional(),
  additional_data: TldData.optional(),
});
export type TradeDomainArgs = z.infer<typeof TradeDomainArgs>;

export const RestoreDomainArgs = z.object({
  id: Id,
  domain: DomainRef.optional(),
});
export type RestoreDomainArgs = z.infer<typeof RestoreDomainArgs>;

export const RestartDomainOperationArgs = z.object({
  id: Id,
  auth_code: z.string().optional(),
  domain: CheckedDomain.optional(),
});
export type RestartDomainOperationArgs = z.infer<typeof RestartDomainOperationArgs>;

// ---------------------------------------------------------------------------
// DNS schemas — batch 2 (Phase enterprise)
// ---------------------------------------------------------------------------

/** Openprovider stores any other TTL as 86400 without saying so. */
const DNS_TTLS = [900, 3600, 10800, 21600, 43200, 86400];

const StoredDnsRecord = z.object({
  name: z.string().optional().describe('Host part: "www", or empty for the domain itself'),
  type: z.string().min(1),
  value: z.string().min(1),
  ttl: numeric(z.number().int().positive()),
  prio: numeric(z.number().int().nonnegative()).optional(),
});
const NewDnsRecord = StoredDnsRecord.extend({
  ttl: numeric(z.number().int())
    .refine((ttl) => DNS_TTLS.includes(ttl), {
      message: `Openprovider supports only these TTLs: ${DNS_TTLS.join(', ')}`,
    })
    .describe(`Seconds: ${DNS_TTLS.join(', ')}`),
});
const mxHasPriority: [(r: { type: string; prio?: number | undefined }) => boolean, object] = [
  (r) => r.type.toUpperCase() !== 'MX' || r.prio !== undefined,
  { message: 'required for an MX record', path: ['prio'] },
];
const DnsRecord = NewDnsRecord.refine(...mxHasPriority);
const DnsTemplateRecord = NewDnsRecord.extend({
  id: numeric(z.number().int().nonnegative()).optional(),
}).refine(...mxHasPriority);

const NsGroupMember = z.object({
  id: numeric(z.number().int().nonnegative()).optional(),
  name: z.string().min(1),
  ip: z.string().min(1).optional(),
  ip6: z.string().optional(),
  seq_nr: numeric(z.number().int().nonnegative()).optional(),
});

// path-only arg schemas
export const ZoneNameArg = z.object({ name: z.string().min(1) });
export type ZoneNameArg = z.infer<typeof ZoneNameArg>;

export const NameserverNameArg = z.object({
  name: z
    .string()
    .min(1)
    // /dns/nameservers/groups is the list of groups, not a name server.
    .refine((name) => name.toLowerCase() !== 'groups', { message: 'is not a name server' }),
});
export type NameserverNameArg = z.infer<typeof NameserverNameArg>;

export const NsGroupNameArg = z.object({ ns_group: z.string().min(1) });
export type NsGroupNameArg = z.infer<typeof NsGroupNameArg>;

export const TemplateIdArg = z.object({ id: Id });
export type TemplateIdArg = z.infer<typeof TemplateIdArg>;

const DnsProvider = z
  .string()
  .min(1)
  .describe('Leave out for standard DNS. "sectigo" means paid Premium DNS');

export const ListDnsZonesArgs = z.object({
  ...page,
  name_pattern: z.string().optional().describe('* is a wildcard'),
  type: z.enum(['master', 'slave']).optional(),
  provider: DnsProvider.optional(),
});
export type ListDnsZonesArgs = z.infer<typeof ListDnsZonesArgs>;

export const GetDnsZoneArgs = z.object({
  name: z.string().min(1).describe('Full zone name, such as example.com'),
  with_records: z.boolean().optional(),
  with_dnskey: z.boolean().optional(),
  provider: DnsProvider.optional(),
});
export type GetDnsZoneArgs = z.infer<typeof GetDnsZoneArgs>;

export const DeleteDnsZoneArgs = z.object({
  name: z.string().min(1).describe('Full zone name, such as example.com'),
  provider: DnsProvider.optional(),
});
export type DeleteDnsZoneArgs = z.infer<typeof DeleteDnsZoneArgs>;

export const ListDnsZoneRecordsArgs = z.object({
  name: z.string().min(1).describe('Full zone name, such as example.com'),
  ...page,
  type: z.string().optional(),
  record_name_pattern: z.string().optional().describe('* is a wildcard'),
  value_pattern: z.string().optional().describe('* is a wildcard'),
  zone_provider: DnsProvider.optional(),
});
export type ListDnsZoneRecordsArgs = z.infer<typeof ListDnsZoneRecordsArgs>;

export const ListNameserversArgs = z.object({ ...page, pattern: z.string().optional() });
export type ListNameserversArgs = z.infer<typeof ListNameserversArgs>;

export const ListNsGroupsArgs = z.object({ ...page, ns_group_pattern: z.string().optional() });
export type ListNsGroupsArgs = z.infer<typeof ListNsGroupsArgs>;

export const ListDnsTemplatesArgs = z.object({ ...page, name_pattern: z.string().optional() });
export type ListDnsTemplatesArgs = z.infer<typeof ListDnsTemplatesArgs>;

export const NoArgs = z.object({});
export type NoArgs = z.infer<typeof NoArgs>;

// zones
export const CreateDnsZoneArgs = z.object({
  domain: DomainRef,
  provider: DnsProvider.optional(),
  type: z.enum(['master', 'slave']),
  master_ip: z.string().optional(),
  secured: z.boolean().optional(),
  template_name: z.string().optional(),
  is_spamexperts_enabled: z.boolean().optional(),
  records: z.array(DnsRecord).optional(),
});
export type CreateDnsZoneArgs = z.infer<typeof CreateDnsZoneArgs>;

export const UpdateDnsZoneArgs = z
  .object({
    domain: DomainRef,
    provider: DnsProvider.optional(),
    type: z.enum(['master', 'slave']).optional(),
    master_ip: z.string().optional(),
    secured: z
      .boolean()
      .optional()
      .describe('Not documented for updates. Check the result with get_dns_zone'),
    dnskey: z
      .boolean()
      .optional()
      .describe('Not documented for updates. Check the result with get_dns_zone'),
    template_name: z
      .string()
      .optional()
      .describe('Not documented for updates. Check the result with get_dns_zone'),
    is_spamexperts_enabled: z.boolean().optional(),
    records: z
      .object({
        add: z.array(DnsRecord).optional(),
        update: z
          .array(z.object({ original_record: StoredDnsRecord, record: DnsRecord }))
          .optional()
          .describe('Changes a record in place. original_record must match the stored record'),
        remove: z.array(StoredDnsRecord).optional(),
      })
      .optional(),
  })
  .refine(
    ({ domain: _domain, records, ...rest }) =>
      Object.values(rest).some((v) => v !== undefined) ||
      Object.values(records ?? {}).some((list) => list !== undefined && list.length > 0),
    'nothing to change: give records to add, update or remove, or another setting',
  );
export type UpdateDnsZoneArgs = z.infer<typeof UpdateDnsZoneArgs>;

// nameservers
export const CreateNameserverArgs = z.object({
  name: z.string().min(1),
  ip: z.string().min(1),
  ip6: z.string().optional(),
});
export type CreateNameserverArgs = z.infer<typeof CreateNameserverArgs>;

export const UpdateNameserverArgs = z.object({
  name: z.string().min(1),
  ip: z.string().min(1),
  ip6: z.string().optional(),
});
export type UpdateNameserverArgs = z.infer<typeof UpdateNameserverArgs>;

// ns groups
export const CreateNsGroupArgs = z.object({
  ns_group: z.string().min(1),
  name_servers: z.array(NsGroupMember).min(1),
});
export type CreateNsGroupArgs = z.infer<typeof CreateNsGroupArgs>;

export const UpdateNsGroupArgs = z.object({
  ns_group: z.string().min(1),
  name_servers: z.array(NsGroupMember).min(1),
});
export type UpdateNsGroupArgs = z.infer<typeof UpdateNsGroupArgs>;

// templates
export const CreateDnsTemplateArgs = z.object({
  name: z.string().min(1),
  is_spamexperts_enabled: z.boolean().optional(),
  records: z.array(DnsTemplateRecord).optional(),
});
export type CreateDnsTemplateArgs = z.infer<typeof CreateDnsTemplateArgs>;

// domain token
export const CreateDomainTokenArgs = z.object({
  domain: z.string().min(1),
  zone_provider: z.string().min(1),
});
export type CreateDomainTokenArgs = z.infer<typeof CreateDomainTokenArgs>;

// ---------------------------------------------------------------------------
// Catalog + tag schemas — batch 3 (Phase enterprise)
// ---------------------------------------------------------------------------

export const ListTldsArgs = z.object({
  ...page,
  // All extensions at once take Openprovider over a minute.
  limit: numeric(z.number().int().min(1).max(500)).default(100),
  name_pattern: z.string().optional().describe('* is a wildcard'),
  only_names: z.boolean().optional().describe('Names only. Much shorter, use it for overviews'),
  is_active: z.boolean().optional(),
});
export type ListTldsArgs = z.input<typeof ListTldsArgs>;

export const GetTldArgs = z.object({
  name: z.string().min(1).describe('Extension without a leading dot'),
  with_restrictions: z.boolean().optional(),
  with_price: z.boolean().optional(),
  with_description: z.boolean().optional(),
});
export type GetTldArgs = z.infer<typeof GetTldArgs>;

const DomainPriceOperation = z.enum(['create', 'transfer', 'restore', 'renew', 'trade', 'update']);

export const GetDomainPriceArgs = z.object({
  domain: DomainRef,
  operation: DomainPriceOperation,
  period: numeric(z.number().int().min(1).max(10))
    .optional()
    .describe('Years. Only counts for create, and defaults to 1'),
  additional_data: z
    .object({
      idn_script: z.string().optional(),
    })
    .optional(),
});
export type GetDomainPriceArgs = z.infer<typeof GetDomainPriceArgs>;

export const CreateTagArgs = z.object({
  key: z.literal('customer').describe('The only key Openprovider allows'),
  value: z.string().min(1),
});
export type CreateTagArgs = z.infer<typeof CreateTagArgs>;

export const DeleteTagArgs = z.object({
  key: z.string().min(1),
  value: z.string().min(1),
});
export type DeleteTagArgs = z.infer<typeof DeleteTagArgs>;

// ---------------------------------------------------------------------------
// SSL schemas — batch 4 (Phase enterprise)
// ---------------------------------------------------------------------------

// Path-id args
export const SslOrderIdArg = z.object({ id: Id });
export type SslOrderIdArg = z.infer<typeof SslOrderIdArg>;

export const SslProductIdArg = z.object({ id: Id });
export type SslProductIdArg = z.infer<typeof SslProductIdArg>;

export const ListSslProductsArgs = z.object({
  ...page,
  with_supported_software: z
    .boolean()
    .optional()
    .describe('Adds the software_id values that create_ssl_order accepts'),
});
export type ListSslProductsArgs = z.infer<typeof ListSslProductsArgs>;

export const ListSslOrdersArgs = z.object({
  ...page,
  status: z.array(z.string().min(1)).optional(),
  common_name_pattern: z.string().optional().describe('* is a wildcard'),
  contact_handle: z.string().optional(),
  show_expiring: z.boolean().optional().describe('Only certificates that expire within 30 days'),
  order_by: z.object({ expiration_date: SortOrder }).optional(),
});
export type ListSslOrdersArgs = z.infer<typeof ListSslOrdersArgs>;

// Query-arg
export const GetSslApproverEmailsArgs = z.object({
  domain: z.string().min(1),
  // Openprovider answers code 1000 without it: the allowed addresses depend on the product.
  product_id: Id.describe('Product id from list_ssl_products'),
});
export type GetSslApproverEmailsArgs = z.infer<typeof GetSslApproverEmailsArgs>;

// Shared SSL order body helpers (non-exported)
const DomainValidationMethod = z.object({
  host_name: z.string().min(1),
  method: z.enum(['dns', 'email', 'http']),
});

/**
 * Repair a PEM blob (CSR/cert/key) whose newlines were escaped or stripped in
 * transit. This happens routinely when a PEM produced by one tool (e.g.
 * `create_csr`, which returns it inside a JSON string with `\n` escapes) is
 * round-tripped through an LLM/client into another tool: the newlines arrive
 * as literal `\n`, as spaces, or dropped entirely. Openprovider's CSR
 * endpoints reject such input as `code 1030 "Invalid CSR"` (verified live
 * 2026-06-24). We unescape literal `\n`/`\r\n`, then re-wrap the base64 body of
 * the CSR block into canonical 64-char lines. Non-PEM input is returned
 * unchanged (after unescaping) so the upstream still produces its own error.
 */
export function normalizePemCsr(input: string): string {
  const unescaped = input.replace(/\\r\\n|\\n/g, '\n').trim();
  const label = unescaped.includes('-----BEGIN NEW CERTIFICATE REQUEST-----')
    ? 'NEW CERTIFICATE REQUEST'
    : 'CERTIFICATE REQUEST';
  const begin = `-----BEGIN ${label}-----`;
  const from = unescaped.indexOf(begin);
  const to = unescaped.indexOf(`-----END ${label}-----`, from + begin.length);
  if (from === -1 || to === -1) return unescaped;
  const body = unescaped.slice(from + begin.length, to).replace(/\s+/g, '');
  const wrapped = body.replace(/.{1,64}/g, '$&\n').trimEnd();
  return `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----`;
}

/** A CSR/PEM string, repaired for mangled newlines before it reaches Openprovider. */
const PemCsrString = z
  .string()
  .min(1)
  .max(16_384)
  .refine((pem) => !/PRIVATE KEY/.test(pem), {
    message: 'contains a private key. Send only the CERTIFICATE REQUEST block',
  })
  .transform(normalizePemCsr);

const SignatureHash = z
  .string()
  .min(1)
  .describe('Always the literal "sha2". Names such as sha256 are rejected with code 1048');

const SslOrderBody = z.object({
  approver_email: z.string().min(1).describe('One of get_ssl_approver_emails'),
  autorenew: z.enum(['on', 'off']),
  csr: PemCsrString,
  domain_amount: numeric(z.number().int().nonnegative()).describe('Number of regular host names'),
  domain_validation_methods: z.array(DomainValidationMethod).min(1),
  enable_dns_automation: z.boolean(),
  host_names: z.array(z.string().min(1)).min(1).describe('Every name the certificate covers'),
  organization_handle: z.string().min(1).describe('Customer handle from list_customers'),
  period: numeric(z.number().int().positive()).describe(
    'One of the prices[].period values of the product in list_ssl_products',
  ),
  product_id: Id.describe('Product id from list_ssl_products'),
  signature_hash_algorithm: SignatureHash,
  software_id: z
    .string()
    .min(1)
    .describe('From list_ssl_products with with_supported_software: true'),
  start_provision: z.boolean(),
  technical_handle: z.string().min(1).describe('Customer handle from list_customers'),
  wildcard_domain_amount: numeric(z.number().int().nonnegative()).describe(
    'Number of wildcard host names',
  ),
});

export const CreateSslOrderArgs = SslOrderBody;
export type CreateSslOrderArgs = z.infer<typeof CreateSslOrderArgs>;

// An update only changes the supplied fields, so the create body is made
// optional here — requiring the full SslOrderBody (csr, approver_email, …) on
// every update was a bug (TestRail T21986). `id` stays required.
// The product, term and domain counts cannot be changed on an existing order.
const NO_EFFECT = 'Fixed when ordered. Accepted for older calls, has no effect here';
const USE_UPDATE = 'Accepted for older calls, has no effect here. Change it with update_ssl_order';
const FixedAfterOrder = {
  period: numeric(z.number()).optional().describe(NO_EFFECT),
  product_id: Id.optional().describe(NO_EFFECT),
  domain_amount: numeric(z.number()).optional().describe(NO_EFFECT),
  wildcard_domain_amount: numeric(z.number()).optional().describe(NO_EFFECT),
};
export const UpdateSslOrderArgs = SslOrderBody.partial()
  .extend({ id: Id, ...FixedAfterOrder })
  .refine(...changesSomething('id', Object.keys(FixedAfterOrder)));
export type UpdateSslOrderArgs = z.infer<typeof UpdateSslOrderArgs>;

// The other three are no part of Openprovider's reissue either, but were
// required here once, so they are still accepted.
export const ReissueSslOrderArgs = SslOrderBody.extend({
  id: Id,
  ...FixedAfterOrder,
  autorenew: SslOrderBody.shape.autorenew.optional().describe(USE_UPDATE),
  start_provision: SslOrderBody.shape.start_provision.optional().describe(USE_UPDATE),
  technical_handle: SslOrderBody.shape.technical_handle.optional().describe(USE_UPDATE),
});
export type ReissueSslOrderArgs = z.infer<typeof ReissueSslOrderArgs>;

// Renew / Cancel
export const RenewSslOrderArgs = z.object({
  id: Id,
  enable_dns_automation: z.boolean(),
});
export type RenewSslOrderArgs = z.infer<typeof RenewSslOrderArgs>;

export const CancelSslOrderArgs = z.object({ id: Id });
export type CancelSslOrderArgs = z.infer<typeof CancelSslOrderArgs>;

// Approver-email actions
export const UpdateSslApproverEmailArgs = z.object({
  id: Id,
  approver_email: z.string().min(1),
});
export type UpdateSslApproverEmailArgs = z.infer<typeof UpdateSslApproverEmailArgs>;

export const ResendSslApproverEmailArgs = z.object({ id: Id });
export type ResendSslApproverEmailArgs = z.infer<typeof ResendSslApproverEmailArgs>;

// CSR
export const CreateCsrArgs = z.object({
  bits: numeric(z.number().int().positive()),
  common_name: z.string().min(1),
  country: z.string().min(2).max(2),
  email: z.string().min(1),
  locality: z.string().min(1),
  organization: z.string().min(1),
  signature_hash_algorithm: SignatureHash,
  state: z.string().min(1),
  subject_alternative_name: z.array(z.string()).optional(),
  unit: z.string().optional(),
  with_config: z.boolean().optional(),
});
export type CreateCsrArgs = z.infer<typeof CreateCsrArgs>;

export const DecodeCsrArgs = z.object({ csr: PemCsrString });
export type DecodeCsrArgs = z.infer<typeof DecodeCsrArgs>;

// OTP token
export const CreateSslOtpTokenArgs = z.object({ id: Id });
export type CreateSslOtpTokenArgs = z.infer<typeof CreateSslOtpTokenArgs>;

// ---------------------------------------------------------------------------
// Customer schemas — batch 5 (Phase enterprise)
// ---------------------------------------------------------------------------

const CustomerName = z.object({
  first_name: z.string().min(1),
  last_name: z.string().min(1),
  full_name: z.string().optional(),
  initials: z.string().optional(),
  prefix: z.string().optional(),
});
const CustomerAddress = z.object({
  street: z.string().min(1),
  number: z.string().min(1),
  city: z.string().min(1),
  zipcode: z.string().min(1),
  state: z.string().optional(),
  country: z.string().min(2).max(2),
  suffix: z.string().optional(),
});
const CustomerPhone = z.object({
  country_code: z.string().min(1),
  area_code: z.string().min(1),
  subscriber_number: z.string().min(1),
});
const CustomerFax = z.object({
  country_code: z.string().optional(),
  area_code: z.string().optional(),
  subscriber_number: z.string().optional(),
});
const CustomerTag = z.object({ key: z.string(), value: z.string() });
const ExtensionAdditionalData = z.object({
  name: z.string(),
  data: z.record(z.string(), z.unknown()),
});

export const CustomerHandleArg = z.object({ handle: z.string().min(1) });
export type CustomerHandleArg = z.infer<typeof CustomerHandleArg>;

export const ListCustomersArgs = z.object({
  ...page,
  pattern: z.string().optional().describe('Matches name, company or handle. * is a wildcard'),
  email_pattern: z.string().optional(),
  company_name_pattern: z.string().optional(),
  last_name_pattern: z.string().optional(),
  handle_pattern: z.string().optional(),
});
export type ListCustomersArgs = z.infer<typeof ListCustomersArgs>;

export const CreateCustomerArgs = z.object({
  email: z.string().min(1),
  username: z
    .string()
    .min(1)
    .optional()
    .describe('Not needed. Openprovider creates the customer without it'),
  name: CustomerName,
  address: CustomerAddress,
  phone: CustomerPhone,
  fax: CustomerFax.optional(),
  tags: z.array(CustomerTag).optional(),
  company_name: z.string().optional(),
  comments: z.string().optional(),
  locale: z.string().optional(),
  vat: z.string().optional(),
  additional_data: z.record(z.string(), z.unknown()).optional(),
  extension_additional_data: z.array(ExtensionAdditionalData).optional(),
});
export type CreateCustomerArgs = z.infer<typeof CreateCustomerArgs>;

// Update: handle (path) + partial body (everything else optional; username NOT updatable)
export const UpdateCustomerArgs = z
  .object({
    handle: z.string().min(1),
    email: z.string().min(1).optional(),
    name: CustomerName.partial().optional(),
    address: CustomerAddress.partial().optional(),
    phone: CustomerPhone.partial().optional(),
    fax: CustomerFax.optional(),
    tags: z.array(CustomerTag).optional(),
    company_name: z.string().optional(),
    comments: z.string().optional(),
    locale: z.string().optional(),
    vat: z.string().optional(),
    additional_data: z.record(z.string(), z.unknown()).optional(),
    extension_additional_data: z.array(ExtensionAdditionalData).optional(),
  })
  .refine(...changesSomething('handle'));
export type UpdateCustomerArgs = z.infer<typeof UpdateCustomerArgs>;

// ---------------------------------------------------------------------------
// Email, DMARC, and SpamExperts schemas — batch 6 (Phase enterprise)
// ---------------------------------------------------------------------------

// path-arg schemas
export const EmailTemplateIdArg = z.object({ id: Id });
export type EmailTemplateIdArg = z.infer<typeof EmailTemplateIdArg>;

export const EasyDmarcIdArg = z.object({ id: Id });
export type EasyDmarcIdArg = z.infer<typeof EasyDmarcIdArg>;

const Bundle = z.boolean().describe('True only for the old bundled SpamExperts subscription');

export const SpamExpertsDomainArg = z.object({
  domain_name: z.string().min(1),
  bundle: Bundle.optional(),
});
export type SpamExpertsDomainArg = z.infer<typeof SpamExpertsDomainArg>;

// dmarc query-arg
export const ListEmailTemplatesArgs = z.object({ ...page, group: z.string().optional() });
export type ListEmailTemplatesArgs = z.infer<typeof ListEmailTemplatesArgs>;

export const ListEmailVerificationDomainsArgs = z.object({
  ...page,
  domain: z.string().optional(),
  email: z.string().optional(),
  handle: z.string().optional(),
  status: z.string().optional(),
  is_suspended: z.boolean().optional(),
});
export type ListEmailVerificationDomainsArgs = z.infer<typeof ListEmailVerificationDomainsArgs>;

export const ListDmarcArgs = z.object({
  ...page,
  status: z.array(z.string().min(1)).optional(),
  domain: DomainRef.optional(),
});
export type ListDmarcArgs = z.infer<typeof ListDmarcArgs>;

export const GetDmarcArgs = z.object({ domain: DomainRef });
export type GetDmarcArgs = z.infer<typeof GetDmarcArgs>;

// email templates (file-private helpers)
const EmailTemplateField = z.object({ name: z.string(), value: z.string() });
const EmailTemplateTag = z.object({ key: z.string(), value: z.string() });
const EmailTemplateBody = z.object({
  group: z
    .string()
    .min(1)
    .describe('Group of an existing template in list_email_templates: errp, foa, ive, tcn or wdrp'),
  name: z.string().min(1),
  fields: z.array(EmailTemplateField).optional(),
  locale: z.array(z.string()).optional(),
  tags: z.array(EmailTemplateTag).optional(),
  is_active: z.boolean().optional(),
  is_default: z.boolean().optional(),
});

export const CreateEmailTemplateArgs = EmailTemplateBody.extend({
  id: numeric(z.number()).optional().describe('Accepted for older calls, has no effect'),
});
export type CreateEmailTemplateArgs = z.infer<typeof CreateEmailTemplateArgs>;

export const UpdateEmailTemplateArgs = EmailTemplateBody.extend({
  id: Id,
});
export type UpdateEmailTemplateArgs = z.infer<typeof UpdateEmailTemplateArgs>;

// email verification (file-private helper)
const EmailVerificationBody = z.object({
  email: z.string().min(1),
  handle: z.string().min(1),
  language: z.string().optional(),
  tag: z.string().optional(),
});

export const StartEmailVerificationArgs = EmailVerificationBody;
export type StartEmailVerificationArgs = z.infer<typeof StartEmailVerificationArgs>;

// The restart endpoint knows no handle.
export const RestartEmailVerificationArgs = EmailVerificationBody.extend({
  handle: z.string().optional().describe('Accepted for older calls, has no effect'),
});
export type RestartEmailVerificationArgs = z.infer<typeof RestartEmailVerificationArgs>;

// dmarc
export const CreateDmarcArgs = z.object({
  domain: DomainRef,
  owner_handle: z.string().min(1),
});
export type CreateDmarcArgs = z.infer<typeof CreateDmarcArgs>;

export const RetryDmarcArgs = z.object({ id: Id });
export type RetryDmarcArgs = z.infer<typeof RetryDmarcArgs>;

export const DmarcSsoLoginArgs = z.object({ id: Id });
export type DmarcSsoLoginArgs = z.infer<typeof DmarcSsoLoginArgs>;

// spam experts (file-private helpers)
const SpamExpertsDestination = z.object({
  hostname: z.string().min(1),
  port: numeric(z.number().int().positive()),
});
const SpamExpertsProducts = z.object({
  archiving: z.boolean(),
  incoming: z.boolean(),
  outgoing: z.boolean(),
});

export const SpamExpertsLoginUrlArgs = z.object({
  bundle: Bundle.default(false),
  domain_or_email: z.string().min(1),
});
export type SpamExpertsLoginUrlArgs = z.infer<typeof SpamExpertsLoginUrlArgs>;

export const CreateSpamExpertsDomainArgs = z.object({
  aliases: z.array(z.string()).optional(),
  bundle: Bundle.default(false),
  destinations: z.array(SpamExpertsDestination).min(1),
  domain_name: z.string().min(1),
  products: SpamExpertsProducts,
});
export type CreateSpamExpertsDomainArgs = z.infer<typeof CreateSpamExpertsDomainArgs>;

export const UpdateSpamExpertsDomainArgs = z.object({
  domain_name: z.string().min(1),
  bundle: Bundle.default(false),
  destinations: z.array(SpamExpertsDestination).min(1),
  products: SpamExpertsProducts,
  aliases: z
    .object({
      add: z.array(z.string()).optional(),
      remove: z.array(z.string()).optional(),
    })
    .optional(),
});
export type UpdateSpamExpertsDomainArgs = z.infer<typeof UpdateSpamExpertsDomainArgs>;

// batch7: Plesk license schemas

export const PleskKeyIdArg = z.object({ key_id: Id });
export type PleskKeyIdArg = z.infer<typeof PleskKeyIdArg>;

export const ListLicensesArgs = z.object({
  ...page,
  title_pattern: z.string().optional(),
  status: z.string().optional(),
});
export type ListLicensesArgs = z.infer<typeof ListLicensesArgs>;

export const ListLicenseItemsArgs = z.object({ ...page });
export type ListLicenseItemsArgs = z.infer<typeof ListLicenseItemsArgs>;

export const ListPleskLicensesArgs = z.object({
  ...page,
  title_pattern: z.string().optional(),
  key_number: z.string().optional(),
});
export type ListPleskLicensesArgs = z.infer<typeof ListPleskLicensesArgs>;

const PleskLicenseBody = z.object({
  items: z.array(z.string().min(1)).min(1).describe('SKUs from list_license_items'),
  period: numeric(z.number().int().positive()).describe(
    'Billing period, not necessarily years. Compare list_plesk_licenses or ask the user',
  ),
  ip_address_binding: z.string().min(1),
  title: z.string().min(1),
  attached_keys: z.array(z.unknown()).optional(),
  comment: z.string().optional(),
  parent_key_id: numeric(z.number().int().nonnegative()).optional(),
  restrict_ip_binding: z.boolean().optional(),
});

export const CreatePleskLicenseArgs = PleskLicenseBody;
export type CreatePleskLicenseArgs = z.infer<typeof CreatePleskLicenseArgs>;

// Update only changes the supplied fields — requiring the full PleskLicenseBody
// (items, period, title, …) on every update was a bug (TestRail T21997).
// `key_id` stays required.
export const UpdatePleskLicenseArgs = PleskLicenseBody.partial()
  .extend({ key_id: Id, suspended: z.boolean().optional() })
  .refine(...changesSomething('key_id'));
export type UpdatePleskLicenseArgs = z.infer<typeof UpdatePleskLicenseArgs>;

export const ResetPleskHwidArgs = z.object({
  key_id: Id,
  product: z.enum(['plesk']).default('plesk'),
});
export type ResetPleskHwidArgs = z.infer<typeof ResetPleskHwidArgs>;
