# Troubleshooting

For the standalone server in this repository. A failed tool call answers with
`Error (code): explanation`.

## The server does not start

| Message | What to do |
|---|---|
| `missing required environment variable(s)` | Set `OPENPROVIDER_USERNAME` and `OPENPROVIDER_PASSWORD` in the `env` block of your MCP client. A `.env` file is not read. |
| `OPENPROVIDER_BASE_URL must use https` | The address receives your password, so plain http is only accepted for this machine. |
| `OPENPROVIDER_TOOLSETS does not know ...` | Use the group names from the message. |
| A syntax error, or `node: not found` | Install Node.js 22 or later. |

The server writes its messages to stderr. Most MCP clients keep that in a log
file. Every change and every failed call gets one line with the time, the tool,
the outcome, the duration and the id of the record. Passwords and all other
inputs are never logged.

## Login problems

| Code | Meaning | What to do |
|---|---|---|
| `openprovider_auth_failed`, `openprovider_invalid_credentials` | Openprovider refused the username or password. | Correct them and restart the server. A refused login is remembered for a minute, so repeated calls cannot lock the account. |
| `openprovider_2fa_enabled` | The user has two-factor authentication, which the API does not support. | Use a separate API user without it. |
| `openprovider_api_access_disabled` | The user may not use the API. | Enable API access for the user in the control panel. |
| `openprovider_ip_blocked` | Your IP address is not allowed. | Check the IP lists of the user in the control panel. |

## A change was refused

| Code | Meaning | What to do |
|---|---|---|
| `read_only` | The server runs read-only, which is the default. | Set `OPENPROVIDER_ALLOW_WRITES=true` and restart. |
| `tool_disabled` | `OPENPROVIDER_TOOLSETS` leaves this tool out. | Add its group. |
| `validation_failed` | An input is missing, unknown or invalid. Nothing was sent. | Follow the message. |
| `domain_mismatch` | The id belongs to another domain than the one named. Nothing was changed. | Look up the id with `list_domains` and `full_name`. |
| `insufficient_balance` | The account balance is too low. | Add funds in the control panel. |
| `rate_limited` | Too many requests. | Wait at least five minutes. More calls can extend the block. |

## `outcome_unknown`

After a change was sent, the connection was lost, Openprovider did not answer in
time, or it answered with an error that does not say whether the change was made. It may have been made. The server never repeats such a request by
itself, because that could order something twice.

Look at the account first. For a registration use `list_domains` with
`full_name`. For a renewal compare `renewal_date` in `get_domain`. Repeat the
call only when the change is not there.

Registrations, renewals, transfers and SSL orders may take up to 110 seconds.
If your client gives up earlier, raise its tool timeout.

## Too many tools

Some clients limit the number of tools, and every tool costs tokens. Set
`OPENPROVIDER_TOOLSETS` to the groups you use, for example `domains,dns`.

## Getting help

Report bugs in [the issue tracker](https://github.com/openprovider/openprovider-mcp/issues).
Leave out passwords, auth codes and customer data. For questions about your
account or an order, contact Openprovider support.
