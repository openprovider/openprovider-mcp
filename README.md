# Openprovider MCP Server

**Official Model Context Protocol server for the Openprovider API.**

Maintained by Openprovider.

Connect Claude, or any [Model Context Protocol](https://modelcontextprotocol.io)
client, to your Openprovider account to manage domains, DNS, SSL certificates,
contacts, email and licences in natural language.

---

## What you get

**96 tools** across the Openprovider API:

| Area | Examples |
|---|---|
| Domains | `check_domain`, `register_domain`, `renew_domain`, `transfer_domain`, `update_domain`, `delete_domain`, `restore_domain`, `suggest_domain` |
| Transfers & auth codes | `get_domain_authcode`, `reset_domain_authcode`, `approve_domain_transfer`, `send_foa1_domain_transfer` |
| DNS | `list_dns_zones`, `create_dns_zone`, `update_dns_zone`, `list_dns_zone_records`, DNS templates, nameservers, NS groups |
| SSL | `list_ssl_products`, `create_ssl_order`, `renew_ssl_order`, `reissue_ssl_order`, `create_csr`, `decode_csr`, approver emails |
| Contacts & customers | `list_contacts`, `create_contact`, `update_contact`, `list_customers`, `create_customer`, tags, email verification |
| Email | Email templates, SpamExperts domains |
| DMARC | `list_dmarc_subscriptions`, `create_dmarc`, `get_dmarc`, `retry_dmarc` |
| Licences | Plesk licences, purchased licences and the SKUs you can order |
| Pricing, TLDs & balance | `get_domain_price`, `list_tlds`, `get_tld`, `get_account_balance` |

Every tool and its input is described in [docs/tools.md](docs/tools.md).

## Quick start

Requires **Node.js 22+** and an Openprovider account with API access enabled.

### Claude Desktop / Claude Code

Add to your MCP client configuration:

```json
{
  "mcpServers": {
    "openprovider": {
      "command": "npx",
      "args": ["-y", "openprovider-mcp"],
      "env": {
        "OPENPROVIDER_USERNAME": "your-openprovider-username",
        "OPENPROVIDER_PASSWORD": "your-openprovider-password"
      }
    }
  }
}
```

For Claude Code:

```bash
claude mcp add openprovider \
  -e OPENPROVIDER_USERNAME=your-username \
  -e OPENPROVIDER_PASSWORD=your-password \
  -- npx -y openprovider-mcp
```

The server starts **read-only**. To let it register, renew, change or delete
things, add `OPENPROVIDER_ALLOW_WRITES=true` to the same `env` block.

### From source

```bash
git clone https://github.com/openprovider/openprovider-mcp.git
cd openprovider-mcp
npm install
OPENPROVIDER_USERNAME=... OPENPROVIDER_PASSWORD=... npm start
```

In PowerShell, set the variables first:

```powershell
$env:OPENPROVIDER_USERNAME = "..."; $env:OPENPROVIDER_PASSWORD = "..."; npm start
```

## Configuration

| Variable | Required | Description |
|---|---|---|
| `OPENPROVIDER_USERNAME` | yes | Openprovider account username |
| `OPENPROVIDER_PASSWORD` | yes | That account's password |
| `OPENPROVIDER_ALLOW_WRITES` | no | `true` offers the tools that change the account. Anything else keeps the server read-only |
| `OPENPROVIDER_TOOLSETS` | no | Offer only some groups, such as `domains,dns`. Groups: `domains`, `dns`, `ssl`, `customers`, `email`, `licenses` |
| `OPENPROVIDER_BASE_URL` | no | Another API address, https only. The Openprovider test environment is `https://api.sandbox.openprovider.nl/v1`. `OPENPROVIDER_API_URL` works too |

Credentials are read from the environment, used only to obtain an API token from
Openprovider, and are never written to disk or logged.

> **Do not enable two-factor authentication on a user used for API access.**
> Openprovider rejects 2FA logins over the API — the server reports this as
> `Openprovider 10006: Two factor authenticator required`. Use a dedicated API
> user without 2FA.

## Hosted option

Openprovider also runs a hosted, multi-tenant deployment at
**https://mcp.openprovider.com** with a dashboard, API keys, team management,
approval policies and an audit log. See
[docs/MCP-SERVER.md](docs/MCP-SERVER.md) for client setup against the hosted
endpoint. This repository is the standalone, self-hosted server.

## Safety

With `OPENPROVIDER_ALLOW_WRITES=true` many tools place **real, billable and often
irreversible** orders. This server has no approval step of its own: a tool runs
as soon as your MCP client calls it. Keep the client's own confirmation prompts
on, and use a test account while you are exploring.

- A change that was interrupted is never repeated by the server. It answers
  `outcome_unknown` and says what to check.
- `renew_domain` and `delete_domain` refuse an id that belongs to another domain
  than the one named in the call.
- Transfer codes, spam filter passwords and identity numbers are left out of
  lists and customer details.

## Try it without an account

`npm run demo` registers, configures and renews a domain against a simulated
Openprovider. With your credentials in the environment, `npm run demo -- --live`
runs a read-only check of your real account.

## Documentation

- [Tool reference](docs/tools.md): every tool and its input
- [Hosted endpoint setup guide](docs/MCP-SERVER.md) — for `mcp.openprovider.com`, not this standalone server
- [Troubleshooting](docs/troubleshooting.md)
- [Examples](examples/)
- [Openprovider API documentation](https://developer.openprovider.com)

## Security

Please report vulnerabilities privately — see [SECURITY.md](SECURITY.md).
Do not open a public issue for a security problem.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT — see [LICENSE](LICENSE).
