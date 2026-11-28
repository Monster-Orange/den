# CLI

The `<cli>` command line: `bin/den` runs `index.ts` for every command, `create-main.ts` for `create` and
`mcp-main.ts` for the MCP server. It parses the command, checks the config, and runs the operation, either
itself or, for a person-only verb, through the running web server.

## Words

- **`DenCLI`**: the class in `index.ts` whose `switch` on the first argument dispatches every command (`up`, `down`, `web`, `agents`, `gate`, `hub`, `doctor` and the rest) to its `*-command.ts` file.
- **agent operation**: one of `agent-ops.ts`'s functions (start, restart, send, stop and the held agent writes), shared by `<cli> agents` and the web server's agent routes; it returns a result and never prints.
- **`AgentError`**: the error an agent operation throws, with words a person can act on.
- **server identity**: whether the server answering on the port is this distribution's (`identifyServer`, `ownServer`); a foreign one gets no request (`ForeignServerError`).
- **person server**: `personServerFor`, the way person-only verbs send their change to the running server with the person token, so the server checks and audits it.
- **`--json`**: setup commands an agent drives print exactly one JSON object on stdout and the rest on stderr (`json-out.ts`).
- **notice**: a line `runServiceCommand` says that must stay on screen (`isNotice`, `printNotice`), unlike spinner lines.
- **target workspace**: the workspace a lifecycle command names its services in when no `-w` says (`resolveTargetWorkspace`).
- **invocation target**: the repo the command was run from, found from the current folder (`resolveInvocationTarget`).
- **session host**: the process that keeps terminals alive past the web server; `<cli> sessions` is its client and `sessions host` runs it.
- **doctor row**: one check `<cli> doctor` prints, each from a `doctor-*.ts` file (where it runs, boxes, VMs, owner, token refusals and others).

## Owns

- Argument parsing and help text (`flag-parser.ts`, `up-args.ts`, each command's own usage).
- Starting, stopping and restarting the web server as a process (`web-command.ts`, `resolveServerEntrypoint`), and its launchd service (`service-command.ts`, `web-service.ts`).
- The terminal output: tables, spinners, prompts and the results viewer (`table.ts`, `spinner.ts`, `prompts.ts`, `results-viewer.ts`).
- The operations the web server reuses: agent operations, onboarding reads (`onboard-reads.ts`), repo add (`repo-command.ts`), the test runner (`test-runner.ts`), setting changes (`setting-change.ts`).
- `create`, the entry that makes a new distribution before one exists (`create-main.ts`, `create.ts`).

## Never does

- Never imports `src/ui/server`: it starts the server with `index.ts` or `dist/src/ui/server/index.js` as a separate process and talks to it over HTTP.
- Never writes a person-only change itself: those verbs go through the running server (`person-server.ts`).
- Never speaks MCP itself: `mcp-main.ts` hands `<cli> mcp` to `src/ui/mcp/server.ts`, and `mcp-stdout-guard.ts` keeps stdout for the protocol.
- `src/shared` and `src/pillars` never import this folder.

## Entry points

- `src/ui/cli/index.ts`: the CLI process `bin/den` runs; `DenCLI` dispatches every command.
- `src/ui/cli/agent-ops.ts`: `restartAgent`, `sendFirstInstruction`, `runningAgentIds`, `AgentError`, used by the web server's agent, workspace and Hub routes.
- `src/ui/cli/web-command.ts`: `cmdWeb`, `resolveServerEntrypoint`, `isDenWebRunning`, starting and finding the web server.
- `src/ui/cli/server-identity.ts`: `ownServer`, `identifyServer`, used by `src/ui/mcp` before any call.
- `src/ui/cli/onboard-reads.ts`: `processPathRules` and the onboarding reads the server's `/api/onboard/*` routes and the MCP tools answer with.
- `src/ui/cli/sessions-command.ts`: `cmdSessions`, the session host's client; its `state` words a session's state for the server's session routes too.
- `src/ui/cli/mcp-main.ts`: the `<cli> mcp` process, which calls `runMcp`.
