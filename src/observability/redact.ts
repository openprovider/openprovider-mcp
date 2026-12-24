export const REDACTED = '[REDACTED]';

// Single source of truth per spec §8. Order: alphabetical for snapshot stability.
export const REDACTED_PATHS = new Set<string>([
  'activation_code',
  'api_key',
  'auth_code',
  'authorization',
  'ciphertext',
  'client_secret',
  'contact.inn',
  'contact.password',
  'contact.social_security_number',
  'cookie',
  'data.token',
  'internal_auth_code',
  'password',
  'plaintext',
  'refresh_token',
  'secret_key',
  'smtp_password',
  'trade_auth_key',
  'user_password',
  'wrapped_dek',
]);

/** Identity and registry secrets, for example inside additional_data. */
export const IDENTITY_FIELD =
  /^(passport_|social_security_number$|birth_|tax_payer_number$|id_number$|customer_uin$|admin_sing_pass_id$|ens_key$|ens_auth_id$)/;

export function redactSensitive(value: unknown, prefix = ''): unknown {
  if (Array.isArray(value)) return value.map((v) => redactSensitive(v, prefix));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (REDACTED_PATHS.has(path) || REDACTED_PATHS.has(k) || IDENTITY_FIELD.test(k)) {
        out[k] = REDACTED;
      } else {
        out[k] = redactSensitive(v, path);
      }
    }
    return out;
  }
  if (typeof value === 'string' && value.includes('PRIVATE KEY-----')) return REDACTED;
  return value;
}
