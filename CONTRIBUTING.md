# Contributing

Open an issue before you start on something large. Report security problems the
way [SECURITY.md](SECURITY.md) describes, not in an issue.

## Set up

You need Node.js 22 or later.

```bash
npm install     # also builds dist/
npm test        # type check, build and tests
npm run demo    # a customer journey against a simulated Openprovider
npm run bench   # speed, memory and size of the tool list
```

The tests, the demo and the benchmark use a simulated Openprovider in
`test/support`. They need no account and never call the real API.

## Where things are

| Path | Contents |
|---|---|
| `src/index.ts` | Starting and stopping the process |
| `src/server.ts` | Configuration, the tool list and running one tool call |
| `src/tools/` | One file per tool: name, description, input and handler |
| `src/registry.ts` | The list of all tools |
| `src/annotations.ts` | Which tools are read-only or destructive |
| `src/openprovider/types.ts` | The input fields of every tool |
| `src/openprovider/client.ts` | Requests to Openprovider, including retries and timeouts |
| `src/openprovider/errors.ts` | What the user reads for each Openprovider error code |

## Add or change a tool

1. Take the endpoint and its fields from the
   [Openprovider API documentation](https://developer.openprovider.com).
2. Add the input to `types.ts`, the request to `client.ts` and a file in `tools/`.
3. Add the tool to `registry.ts` and `annotations.ts`. When in doubt, mark it as
   not read-only and as destructive.
4. Add its endpoint to `test/tools.test.mjs`.
5. Run `npm run docs:tools` and `npm test`.

Two rules protect the people who use this server:

- A request that can order or change something is never repeated after a timeout
  or a lost connection.
- Passwords, auth codes and customer data never go to the log.

Contributions are licensed under the [MIT license](LICENSE).
