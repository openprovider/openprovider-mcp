# Openprovider MCP Server

Connect AI assistants like Claude, Cursor, and other MCP-compatible tools to
your Openprovider account. Once connected, you can manage domains, DNS, SSL
certificates, customers, email, and licenses through natural-language
conversation — with policy controls, spend caps, and approval gates set
per tool. By default, billable operations and deletions wait for approval; see
[The approval flow](#the-approval-flow) for
what runs immediately.

The server implements the [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) over Streamable HTTP. It is multi-tenant: each team connects its own
Openprovider reseller credentials and gets isolated data, policies, and audit
trails.

## Key capabilities

- **98 tools** covering the Openprovider API surface:
  - **Domains** — check availability (with pricing), register, renew, transfer,
    trade, restore, suggest names, manage auth codes and transfers
  - **DNS** — zones, records, nameservers, nameserver groups, templates
  - **Contacts & customers** — create, update, delete, list
  - **SSL** — products, orders, CSR create/decode, approver emails
  - **Email** — templates, verification, DMARC, Spam Experts
  - **Licenses** — Plesk license lifecycle
- **Policy engine** — per-tenant allow / confirm / deny modes per tool, TLD
  allowlists/denylists, monthly spend caps in EUR
- **Approval flow** — tools in `confirm` mode return a confirmation request
  instead of executing, and run only once approved: by a signed-in user with
  an approver role (owner or admin by default), or by any of the tenant's API
  keys with write access. By default this covers billable operations and
  deletions
- **Role-based access** — owner, admin, operator, viewer, and read-only auditor
  roles per team member. API keys act as a **service principal**, an identity
  of their own rather than one of these roles
- **Tamper-evident audit log** — every tool call is recorded in a hash-chained
  ledger, viewable from the dashboard

## Prerequisites

1. **An account on the dashboard.** Sign up at `https://mcp.openprovider.com/dashboard/signup`.
2. **Openprovider reseller credentials connected.** From the dashboard, open
   **Openprovider** and enter your Openprovider username and password. The
   password is encrypted with a per-tenant key and never stored in plaintext.

That is all you need to sign in from a client with your browser. If you are
connecting a **machine, agent or CI job** instead of a person, also issue an
**API key**: from the dashboard open **API keys**, create one, and store the
`op_live_…` value — it is **shown exactly once**. Keys can be revoked any time
from the same page.

## Two ways to connect

- **Sign in with your browser (recommended for people).** Point the client at
  the server URL with no credentials. It opens a browser, you sign in with your
  dashboard email and password, and you approve the tools the app may use. You
  get a short-lived token that refreshes on its own and that an owner or admin
  can revoke from the dashboard **Connected apps** page. Nothing is copied or
  pasted, and the connecting app never sees your Openprovider reseller password.
- **Use an API key (recommended for machines).** Pass an `op_live_…` key as a
  Bearer header. No browser, and keys do not expire: a key stays valid until
  it is revoked. The right fit for agents, scripts and CI. Both methods work on
  the same tenant at once.

> **Where browser sign-in is available.** It is enabled per environment. To
> check a given server, open
> `https://mcp.openprovider.com/.well-known/oauth-authorization-server`: a JSON
> document means browser sign-in is on; a 404 means that server currently
> requires an API key. If a client is not offered a browser login, use the API-key
> form shown alongside each setup below.

## Setup: Claude Code

Claude Code connects to remote MCP servers natively. **Browser sign-in:**

```bash
claude mcp add --transport http openprovider https://mcp.openprovider.com/mcp
```

Run `/mcp` in a session (or `claude mcp login openprovider`) and Claude Code
opens the browser, you sign in, and the token is stored and refreshed for you.

**With an API key** (machines, or a server with sign-in off) — add the header,
or check a `.mcp.json` into your project root:

```bash
claude mcp add --transport http openprovider https://mcp.openprovider.com/mcp \
  --header "Authorization: Bearer op_live_YOUR_KEY_HERE"
```

```json
{
  "mcpServers": {
    "openprovider": {
      "type": "http",
      "url": "https://mcp.openprovider.com/mcp",
      "headers": { "Authorization": "Bearer op_live_YOUR_KEY_HERE" }
    }
  }
}
```

## Setup: Claude Desktop

Newer Claude Desktop builds add remote servers directly (**Settings →
Connectors → Add custom connector**): enter the URL
`https://mcp.openprovider.com/mcp`, and it runs the browser sign-in for you.

Older builds reach remote servers through the `mcp-remote` bridge (Node.js 18+).
**Browser sign-in** — no header. Sign in **once from a terminal first**, then
add the server to Claude Desktop:

```bash
npx -p mcp-remote@latest mcp-remote-client https://mcp.openprovider.com/mcp
```

The browser opens, you sign in and click **Allow**, and the command prints
"Connected successfully!" and exits. Tokens are cached under `~/.mcp-auth`, so
Claude Desktop connects in a few seconds without a browser. Skipping this step
usually ends in a **"Couldn't start… Request timed out"** error: Claude Desktop
gives the bridge about a minute to start, and the bridge holds startup until
you finish signing in.

```json
{
  "mcpServers": {
    "openprovider": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.openprovider.com/mcp"]
    }
  }
}
```

**With an API key**, add the header as two more arguments:

```json
{
  "mcpServers": {
    "openprovider": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote", "https://mcp.openprovider.com/mcp",
        "--header", "Authorization: Bearer op_live_YOUR_KEY_HERE"
      ]
    }
  }
}
```

Fully quit Claude Desktop (macOS: Cmd-Q) and relaunch. The Openprovider tools
then appear in the message composer or under the connectors icon, depending on
your version.

## Setup: Cursor

In **Settings → MCP → Add new global MCP server**, or `.cursor/mcp.json`. A
`url` alone triggers **browser sign-in** — Cursor shows a **Login** action for
the server and opens the browser:

```json
{
  "mcpServers": {
    "openprovider": { "url": "https://mcp.openprovider.com/mcp" }
  }
}
```

**With an API key**, add a `headers` block instead:

```json
{
  "mcpServers": {
    "openprovider": {
      "url": "https://mcp.openprovider.com/mcp",
      "headers": { "Authorization": "Bearer op_live_YOUR_KEY_HERE" }
    }
  }
}
```

## Setup: OpenAI Codex

Codex (CLI and IDE) connects to remote Streamable HTTP servers. **Browser
sign-in:**

```bash
codex mcp add openprovider --url https://mcp.openprovider.com/mcp
codex mcp login openprovider
```

**With an API key**, point `config.toml` at an environment variable that holds
the key:

```toml
[mcp_servers.openprovider]
url = "https://mcp.openprovider.com/mcp"
bearer_token_env_var = "OPENPROVIDER_MCP_KEY"
```

## Alternative: the local npm package

Openprovider also publishes [`openprovider-mcp`](https://www.npmjs.com/package/openprovider-mcp)
on npm. It is a separate MCP server that runs on your own machine, and it works
differently from the hosted server this guide describes:

- It signs in to the Openprovider API with your reseller API username and
  password, set as environment variables. It does not use dashboard sign-in or
  `op_live_…` keys.
- It has no policy modes, approval flow, spend caps, roles or audit log. It is
  read-only by default. With `OPENPROVIDER_ALLOW_WRITES=true`, every write tool,
  including billable and irreversible ones, runs without a confirmation step.

Setup instructions are on its npm page. Use the hosted server unless you
need everything to run locally. Older developer-portal pages referred to a
package named `@openprovider/mcp-server`; that package does not exist, so use
the hosted server or `openprovider-mcp` instead.

## Authentication

The server accepts two kinds of caller, and both resolve to the same tenant with
the same data isolation, policy and audit trail.

**Browser sign-in (OAuth 2.1).** The server is an OAuth 2.1 resource server with
an embedded authorization server: metadata at
`/.well-known/oauth-authorization-server`, Dynamic Client Registration, Client ID
Metadata Documents, PKCE (S256) and resource indicators, so a token issued for
this server cannot be replayed against any other. A token carries the scopes you
approved — `mcp:read` for read-only tools, `mcp:read mcp:write` for the rest —
and the tools a client sees narrow to what its token allows. Tokens are
short-lived and refresh automatically; an owner or admin can revoke any app from
the dashboard **Connected apps** page. Your Openprovider reseller credentials are
never shared with the connecting application — only your dashboard identity is.

**API key.** Pass a tenant key as a Bearer token:

```
Authorization: Bearer op_live_…
```

- Keys are issued and revoked from the dashboard **API keys** page. Only the
  argon2id hash is stored server-side; the plaintext is shown once at issuance.
- A key acts as a **service principal**: it can read everything its tenant
  owns and propose writes. Every key issued from the dashboard has write
  access (`mcp:write`). Tools in `confirm` mode still return a confirmation
  request first, but any of the tenant's keys with write access can approve
  it with `confirm_pending`, including a confirmation proposed by the same
  key or by a signed-in user. An agent on an API key can therefore finish a
  confirm-gated call without a person. Both the proposal and the approval are
  recorded in the audit log. If every approval must come from a person, do
  not issue API keys for the tenant.
- API keys cannot call `create_openprovider_account`. That tool needs a
  signed-in owner (browser sign-in).
- Keys do not expire. Revoke a key to stop it working.
- Prefer one key per client/integration so you can revoke them independently.
- Rotate keys by issuing a new one, updating your client config, then revoking
  the old one.

In both cases the server calls Openprovider with your tenant's own stored
reseller credentials; the token or key you present is never forwarded upstream.

## Usage examples

Ask your assistant things like:

> *"Check if `acme-rockets.com` and `acme-rockets.io` are available, with prices."*

> *"List my DNS zones and show the records for example.com."*

> *"Suggest 10 domain names for a coffee subscription startup."*

> *"Renew example.com for 1 year."* — this one is billable, so read on.

### The approval flow

Whether a tool waits for approval depends on its **policy mode** for your
tenant: `allow` runs immediately, `confirm` waits for approval, and `deny`
blocks the call. Owners change modes on the dashboard **Policy** page, which
also lists the current mode of every tool. The [tool reference](tools.md) in
this repository describes the standalone server, which has no approval step.

Out of the box, these tools are in `confirm` mode:

- Domain lifecycle: `register_domain`, `renew_domain`, `transfer_domain`,
  `trade_domain`, `restore_domain`, `update_domain`, `restart_domain_operation`
- Every `delete_*` tool, plus `cancel_ssl_order`
- Paid products: `create_ssl_order`, `renew_ssl_order`, `reissue_ssl_order`,
  `create_plesk_license`, `update_plesk_license`, `create_dmarc`,
  `create_spam_experts_domain`
- DNS record changes: `update_dns_zone`, because it can remove records
- `update_contact`

Read tools and the other write tools default to `allow` and run immediately.
Some of those change live data, for example `create_dns_zone`,
`update_nameserver` and `update_customer`. Set any of these tools to
`confirm` on the **Policy** page if you want it reviewed first. The policy
does not apply to the control-plane tools `confirm_pending`,
`list_pending_confirmations` and `create_openprovider_account`.

Tenants created before release v0.10.40 keep the policy they already have,
where `update_dns_zone` is `allow`. Owners of those tenants can switch it to
`confirm` on the **Policy** page.

A tool in `confirm` mode does not execute immediately. Instead it returns a
**confirmation request**:

```json
{
  "confirmationId": "1f0c5e2e-…",
  "summary": "renew_domain (est. €12.50)",
  "estimatedCostEur": 12.5,
  "requiredApproverRoles": ["owner", "admin"],
  "expiresAt": "2026-06-11T10:30:00.000Z"
}
```

A signed-in user who holds one of the `requiredApproverRoles` (owner or admin
unless the tenant policy names others) then approves it, either:

- **In chat** — ask the assistant to run `confirm_pending` with the
  confirmation ID. The app must have been granted `mcp:write`, or
- **In the dashboard** — open **Confirmations** and click approve.

Any of the tenant's **API keys** with write access can also approve a
confirmation with `confirm_pending`, whoever proposed it (see
[Authentication](#authentication)). The approver roles apply only to
signed-in users.

Confirmations expire after 5 minutes, are single-use, are bound to the exact
arguments that were proposed, and re-check the live price at approval time — if
the price drifted upward beyond tolerance, the confirmation is rejected and
must be re-proposed.

### Spend caps

Each tenant has a monthly spend cap in EUR (default **€0 — all billable
operations blocked** until an owner raises it). Set it from the dashboard
**Policy** page. Approved operations reserve against the cap atomically, so
concurrent approvals cannot overshoot it.

## Limits to know

| Limit | Value |
|---|---|
| `check_domain` batch size | 15 domains per call (Openprovider rejects more) |
| Confirmation TTL | 5 minutes |
| Default spend cap | €0 (raise it before billable operations) |
| Request timeout to Openprovider | 60 s, or 110 s for registrations, renewals and transfers. Set your client's tool timeout higher |

## Troubleshooting

**`401 Unauthorized` / tools don't load**
If you signed in with your browser, the token expired or was revoked — re-run
the client's login (in Claude Code, `/mcp`) to sign in again. If you use an API
key, it is missing, revoked, or mistyped; issue a fresh one from the
dashboard and update your client config (the plaintext is shown only once).

**`policy_denied`**
The message after the code says why:

- `tool_not_permitted`: the tenant policy denies this tool. An owner can change
  its mode on the **Policy** page.
- `insufficient_role`: your account is a viewer or auditor, which can only run
  read tools. An owner or admin can change your role on the **Team** page.
- `write_scope_required`: the app connected with read-only access (`mcp:read`).
  Reconnect it and approve `mcp:write` on the consent screen, or use an API key
  from the dashboard.

**`spend_cap_exceeded`**
The estimated cost would exceed the monthly cap. Raise the cap on the
**Policy** page or wait for the window to reset.

**`confirmation_expired` / `confirmation_not_found`**
Confirmations are single-use and expire after 5 minutes. Re-run the original
request to get a fresh confirmation.

**`openprovider_not_connected`**
The tenant has no Openprovider credentials onboarded. Connect them from the
dashboard **Openprovider** page.

**`upstream 500: {"desc":"Access denied.","code":10005}`**
Openprovider rejected the call at their edge — typically an IP allowlist on
the Openprovider account that doesn't include the server's egress IP, or
account-level API restrictions. Verify the Openprovider account's API settings.

**Claude Desktop shows no tools after config change**
Fully quit the app (macOS: Cmd-Q) and relaunch — the config is read only at
startup. Then check `~/Library/Logs/Claude/mcp*.log` for connection errors.

**Claude Desktop shows "Couldn't start… Request timed out" during browser sign-in**
Claude Desktop gives a bridge process about a minute to start, and `mcp-remote`
holds startup until the browser sign-in and consent are done. A normal sign-in
takes longer than that, so Desktop marks the server failed and restarts the
bridge — which also bounces the browser tab back to the sign-in page. The
sign-in itself is fine; the badge is just stale. Avoid it by signing in once
from a terminal before launching Desktop (see **Setup: Claude Desktop**), or by
using the built-in **Add custom connector** instead of the bridge.

**SSE disconnect / reconnect noise in `mcp-remote` logs**
Long-idle SSE streams may be dropped by intermediate proxies and re-established
automatically. Harmless as long as tool calls succeed.

## Resources

- **This guide on the web:** `https://mcp.openprovider.com/docs`
- **Tool reference (all 98 tools) on the web:** `https://mcp.openprovider.com/docs/tools`

- [Model Context Protocol documentation](https://modelcontextprotocol.io)
- [Openprovider API documentation](https://developer.openprovider.com)
- Dashboard: `https://mcp.openprovider.com/dashboard` — policies, API keys,
  confirmations, audit log, team management
