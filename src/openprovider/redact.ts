/**
 * PII / credential redaction for Openprovider contact + customer responses.
 *
 * Openprovider's /customers (and /contacts) endpoint conflates customer-contact
 * records with reseller sub-account user records. The latter include API
 * `secret_key`, `username`, `auth_type`, password-state timestamps, and
 * IP-allowlists. Forwarding those raw into an LLM context would leak working
 * API credentials.
 *
 * The fix is allowlist-based: keep only the fields legitimately needed for the
 * contact / registrant use case; drop everything else. Applied at the tool
 * boundary so the raw `OpenproviderClient` still returns OP's response intact
 * for internal callers that may have legitimate need for the extra fields.
 */

/** Top-level fields safe to expose for a contact / customer record. */
const SAFE_CONTACT_FIELDS = new Set([
  'id',
  'handle',
  'name',
  'company_name',
  'email',
  'phone',
  'fax',
  'address',
  'role',
  'locale',
  'reseller_id',
  'comments',
  'tags',
  'vat',
  'gender',
  'additional_data',
  'extension_additional_data',
  // Status, not credentials: these tell a login user or a deleted customer apart.
  'is_active',
  'api_access_enabled',
  'last_login_at',
  'email_verification_status',
  'is_deleted',
  'deleted_at',
]);

/** Identity and registry secrets inside the two additional_data objects. */
const IDENTITY_FIELD =
  /^(passport_|social_security_number$|birth_|tax_payer_number$|id_number$|customer_uin$|ens_key$|ens_auth_id$)/;

/**
 * Leaves identity numbers out and names what was left out. The values are not
 * masked, because a masked value could be written back by update_customer.
 */
function withoutIdentity(value: unknown, removed: string[]): unknown {
  if (Array.isArray(value)) return value.map((v) => withoutIdentity(v, removed));
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (!IDENTITY_FIELD.test(k)) out[k] = withoutIdentity(v, removed);
    else if (v !== null && v !== undefined && v !== '') removed.push(k);
  }
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Redact a single contact / customer record. */
function redactOne(c: unknown): unknown {
  if (!isPlainObject(c)) return c;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(c)) {
    if (SAFE_CONTACT_FIELDS.has(k)) out[k] = c[k];
  }
  const removed: string[] = [];
  for (const k of ['additional_data', 'extension_additional_data']) {
    if (k in out) out[k] = withoutIdentity(out[k], removed);
  }
  if (removed.length > 0) out.hidden_identity_fields = [...new Set(removed)];
  return out;
}

/**
 * Redact PII/credentials from an Openprovider contact-shaped response.
 *
 * Handles three common shapes:
 *   - A list envelope: `{ results: Contact[], total }` → maps each result.
 *   - A bare array of contacts.
 *   - A single contact object.
 *
 * Anything else is returned unchanged (so non-contact payloads pass through if
 * the caller mis-wires this).
 */
export function redactContactPii(payload: unknown): unknown {
  if (Array.isArray(payload)) {
    return payload.map(redactOne);
  }
  if (isPlainObject(payload)) {
    if (Array.isArray(payload.results)) {
      return { ...payload, results: payload.results.map(redactOne) };
    }
    // single contact heuristic: must have either `id` or `handle`
    if ('id' in payload || 'handle' in payload) {
      return redactOne(payload);
    }
  }
  return payload;
}
