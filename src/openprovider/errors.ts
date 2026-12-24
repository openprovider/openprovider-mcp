export class OpenproviderAuthError extends Error {
  readonly code = 'openprovider_auth_failed';
  constructor(message: string) {
    super(message);
    this.name = 'OpenproviderAuthError';
  }
}
export class OpenproviderRateLimitError extends Error {
  readonly code = 'rate_limited';
  constructor(
    message: string,
    public retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'OpenproviderRateLimitError';
  }
}
export class OpenproviderUnavailableError extends Error {
  constructor(
    message: string,
    /** Stable MCP-facing error code (surfaced as the JSON-RPC error data.code). */
    public readonly code?: string,
    /** The raw Openprovider error code from the `{code,desc}` envelope, if any. */
    public readonly opCode?: number,
  ) {
    super(message);
    this.name = 'OpenproviderUnavailableError';
  }
}
/**
 * Openprovider refused what was asked, for example because it does not know the
 * domain. It also answers that as HTTP 500 with a code of its own.
 */
export function isRefusal(
  err: unknown,
): err is OpenproviderClientError | OpenproviderUnavailableError {
  if (err instanceof OpenproviderClientError) {
    return err.opCode === undefined || saysWhy(err.opCode);
  }
  return (
    err instanceof OpenproviderUnavailableError && err.opCode !== undefined && saysWhy(err.opCode)
  );
}

function saysWhy(opCode: number): boolean {
  return !UNDECIDED_CODES.has(opCode) && !ACCOUNT_CODES.has(opCode);
}
export class OpenproviderClientError extends Error {
  constructor(
    message: string,
    public status: number,
    /** Stable MCP-facing error code (surfaced as the JSON-RPC error data.code). */
    public readonly code?: string,
    /** The raw Openprovider error code from the `{code,desc}` envelope, if any. */
    public readonly opCode?: number,
  ) {
    super(message);
    this.name = 'OpenproviderClientError';
  }
}

/** Parse OP's `{code, desc, data}` envelope out of an error body for logging. */
export function opEnvelope(text: string): {
  opCode?: number | undefined;
  opDesc?: string | undefined;
} {
  try {
    const parsed = JSON.parse(text) as { code?: number; desc?: string; data?: unknown };
    // A registry's own reason comes in `data`, for example with code 399.
    const reason = typeof parsed.data === 'string' ? parsed.data.trim().slice(0, 500) : '';
    return {
      opCode: parsed.code,
      opDesc: [parsed.desc, reason].filter(Boolean).join(': ') || undefined,
    };
  } catch {
    return {};
  }
}

export interface UpstreamErrorInfo {
  /** Stable MCP-facing error code. */
  code: string;
  /** Actionable, human-readable message. */
  message: string;
  /** True when retrying cannot possibly help (don't burn the 5xx retry budget). */
  terminal: boolean;
  /** True when the answer does not say whether Openprovider carried out the request. */
  undecided?: true;
}

/** "Unknown error", "database error" and "pending": a change may have been made all the same. */
const UNDECIDED_CODES = new Set([11, 199, 299, 502, 504, 999, 1099]);

/** Login, access and rate limits: the account is refused, whatever it asked for. */
const ACCOUNT_CODES = new Set([50, 196, 4007, 10005, 10006, 10008]);

/**
 * Translate an Openprovider error response into a stable MCP error `code`, an
 * actionable message, and whether a retry could ever help.
 *
 * Openprovider returns several *deterministic business errors* as HTTP 500
 * (not just genuine outages) — e.g. 309 "contract not signed", 196 "invalid
 * credentials". Those are flagged `terminal` so the caller fails fast instead
 * of wasting the 5xx retry budget (and making the user wait ~5s) on an error
 * that will never change on retry.
 *
 * Any other numbered answer is terminal as well. Only a response without an
 * Openprovider code counts as an outage that may pass.
 */
export function mapOpenproviderError(
  status: number,
  opCode: number | undefined,
  opDesc: string | undefined,
  rawText: string,
): UpstreamErrorInfo {
  const suffix = opDesc ? `: ${opDesc}` : '';
  switch (opCode) {
    case 309:
      return {
        code: 'registry_contract_not_signed',
        message:
          'Openprovider requires you to sign the latest registrant contract for this TLD ' +
          'before it can be registered. Sign it in your Openprovider control panel ' +
          `(under Agreements, or when prompted for the TLD), then retry. (Openprovider 309${suffix})`,
        terminal: true,
      };
    case 196:
      return {
        code: 'openprovider_invalid_credentials',
        message:
          'Openprovider rejected the login. Check OPENPROVIDER_USERNAME and OPENPROVIDER_PASSWORD ' +
          `in the MCP client configuration and restart the server. (Openprovider 196${suffix})`,
        terminal: true,
      };
    case 10006:
      return {
        code: 'openprovider_2fa_enabled',
        message:
          'Openprovider refused the API login because two-factor authentication is enabled on ' +
          'this user, and API logins do not support it. Disable it for this user, or create a ' +
          'separate API user without it, update OPENPROVIDER_USERNAME and OPENPROVIDER_PASSWORD ' +
          `and restart the server. (Openprovider 10006${suffix})`,
        terminal: true,
      };
    case 10008:
      return {
        code: 'openprovider_api_access_disabled',
        message:
          'Openprovider accepted the login but API access is disabled for this user. Enable it ' +
          'in the Openprovider control panel (Account, Contact persons) or use another API user. ' +
          `(Openprovider 10008${suffix})`,
        terminal: true,
      };
    case 10005:
      return {
        code: 'openprovider_ip_blocked',
        message:
          'Openprovider refuses calls from this IP address. Stop calling, and check the IP ' +
          'allow and block lists of this API user in the Openprovider control panel. ' +
          `(Openprovider 10005${suffix})`,
        terminal: true,
      };
    case 50:
    case 4007:
      return {
        code: 'rate_limited',
        message:
          'Openprovider is rate limiting this account. Wait at least 5 minutes before calling ' +
          `again: more calls can extend the block. (Openprovider ${opCode}${suffix})`,
        terminal: true,
      };
    case 310:
    case 920:
      return {
        code: 'insufficient_balance',
        message:
          'The Openprovider account balance is too low for this order. Add funds in the ' +
          `Openprovider control panel, then try again. (Openprovider ${opCode}${suffix})`,
        terminal: true,
      };
    case 325:
    case 342:
    case 346:
    case 362:
      return {
        code: 'already_done',
        message:
          'Openprovider says this was already done, so an earlier attempt may have succeeded. ' +
          'Check the domain with list_domains (full_name) before you report a failure or try ' +
          `again. (Openprovider ${opCode}${suffix})`,
        terminal: true,
      };
    case 28021:
      return {
        code: 'fee_acceptance_required',
        message:
          'This change costs a fee that has to be accepted. Ask the user to agree to the amount, ' +
          `then send it in accept_update_fee. (Openprovider 28021${suffix})`,
        terminal: true,
      };
    case 1048:
      return {
        code: 'ssl_invalid_signature_algorithm',
        message: `Send signature_hash_algorithm: "sha2". Other names are rejected. (Openprovider 1048${suffix})`,
        terminal: true,
      };
    case 1700:
      return {
        code: 'email_template_group_invalid',
        message:
          'Openprovider could not create the email template, usually because of "group". Use a ' +
          `group that list_email_templates already shows. (Openprovider 1700${suffix})`,
        terminal: true,
      };
    case 170:
      return {
        code: 'contact_type_required',
        message:
          'Openprovider rejected the contact: a contact "type" field is required. ' +
          `(Openprovider 170${suffix})`,
        terminal: true,
      };
    case 321:
      return {
        code: 'tld_not_tradeable',
        message:
          'This TLD does not support trade_domain. For gTLDs such as .com, change the owner with ' +
          'update_domain and a new owner_handle. .nl owner changes go through the registry (SIDN). ' +
          `(Openprovider 321${suffix})`,
        terminal: true,
      };
    case 25001:
      return {
        code: 'ssl_renew_too_early',
        message:
          'This SSL order cannot be renewed yet — it is too early in the certificate lifecycle. ' +
          `Renew closer to the expiration date. (Openprovider 25001${suffix})`,
        terminal: true,
      };
    case 30001:
      return {
        code: 'dmarc_order_not_retryable',
        message:
          'This EasyDMARC order is not in a retryable state — retry only applies to a ' +
          'failed order. Check its current status with get_dmarc or ' +
          `list_dmarc_subscriptions. (Openprovider 30001${suffix})`,
        terminal: true,
      };
    case 30003:
      return {
        code: 'order_already_active',
        message:
          'Openprovider already has an active order for this item, so a new one cannot be ' +
          'created. This is not a failure: if it is a DMARC/EasyDMARC subscription, the order ' +
          'already exists — view it with get_dmarc or list_dmarc_subscriptions instead of ' +
          `creating another. (Openprovider 30003${suffix})`,
        terminal: true,
      };
    default:
      // A numbered answer is a decision, not an outage. Sending it again only
      // uses up Openprovider's limits, and too many invalid .eu requests get an
      // account blocked until their support lifts it.
      if (opCode && UNDECIDED_CODES.has(opCode)) {
        return {
          code: 'upstream_error',
          message: `Openprovider did not confirm the request${suffix}. (Openprovider ${opCode})`,
          terminal: true,
          undecided: true,
        };
      }
      if (opCode) {
        return {
          code: 'upstream_error',
          message: `Openprovider refused the request${suffix}. (Openprovider ${opCode})`,
          terminal: true,
        };
      }
      if (status === 429) {
        return {
          code: 'rate_limited',
          message:
            'Openprovider is rate limiting this account. Wait a few minutes before calling again.',
          terminal: true,
        };
      }
      // A web page has a doctype, an <html> tag or a closing tag. Plain text may contain "<name>".
      if (/<(!doctype|html|\/[a-z][a-z0-9]*)\b[^<>]*>/i.test(rawText)) {
        return {
          code: 'upstream_error',
          message: `Openprovider is not reachable right now (HTTP ${status}).`,
          terminal: false,
        };
      }
      return {
        code: 'upstream_error',
        message: rawText ? `upstream ${status}: ${rawText.slice(0, 200)}` : `upstream ${status}`,
        terminal: false,
      };
  }
}
