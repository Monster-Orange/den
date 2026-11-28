# MCP server

`<cli> mcp`: an MCP server over stdio that gives agents Den's tools. It is a thin client of the running web
server, so agents and the browser share one state and one set of guards; stdout carries the protocol only.

## Words

- **`DenTool`**: one MCP tool: its name, input schema and the call it makes to the web API.
- **read tool**: a tool that is always registered (`READ_TOOL_NAMES`).
- **action tool**: a tool registered only when the org config names it in `mcp.actions` (`ACTION_TOOL_NAMES`).
- **held write**: an action that waits for a person's Allow in the browser before it runs; the tool only asks.
- **`DenApi`**: the HTTP client for the web server (`createDenApi`); it reaches only an allowed list of routes and sends the agent's audit headers on every call.
- **`Refusal`**: what a guard throws before anything reaches the web API; the tool returns it as an error naming the rule.
- **`McpScope`**: a scoped server pinned to one workspace and one `agent:<id>` actor (`--workspace`, `--actor`), widened only by `--grant` as far as the org config's `agents.<id>.grants` allows (`checkGrants`).
- **scope block**: the `scope` part of a scoped answer, naming the workspace shown and how much is hidden (`scopeBlock`).
- **`org_summary`**: the read that gives every agent all workspaces and repos as names and status counts, with no logs, values, commands, URLs or paths from outside its own workspace (`orgSummary`).
- **row state**: the honest health state every status row carries: up, down, redirect, pending, unknown or not-checked (`rowState`).
- **one-shot**: `--list` prints the tool names and `--call <tool>` runs one tool through the same guards, then exits (`runOneShot`).
- **MCP client**: an agent app `<cli> mcp connect` registers the server with (`MCP_CLIENTS`).

## Owns

- The tool list and each tool's call (`tools.ts`), the guards (`guards.ts`) and the answer shapes agents read (`views.ts`).
- The scope rules on the agent's side: pinning, refusing another workspace, filtering lists (`scope.ts`).
- Checking that the server on the port is this distribution's, and that the engine has not changed under it, before any tool serves data.
- Redacting secrets from every text a tool returns.
- Writing the one MCP entry into a client's own config, or running the client's own `mcp add`, and touching nothing else there (`connect.ts`).

## Never does

- Holds no state of its own: every tool but the gate-slot ones calls the web API through `api.ts`; the gate-slot tools read and write the machine's slot store directly, and give back only the agent's own slots.
- Never starts the web server: a tool says it is down (`DenWebDown`) instead.
- From `src/ui/server` it imports only `engine-stamp.ts`; from `src/ui/cli` only `server-identity.ts`.
- The web server's own checks still apply under its guards; it never replaces them.

## Entry points

- `src/ui/mcp/server.ts`: `runMcp`, `createDenMcpServer`, called by `src/ui/cli/mcp-main.ts` to run `<cli> mcp`.
- `src/ui/mcp/tools.ts`: `toolsFor`, `callTool`, and `approvalsState`, which `<cli> doctor` reads.
- `src/ui/mcp/api.ts`: `createDenApi`, `DenWebDown`, `ForeignWebServer`, the web API client.
- `src/ui/mcp/connect.ts`: `serverSpec`, `MCP_CLIENTS`, `findClient`, used by `<cli> mcp connect`, onboarding and agent start.
- `src/ui/mcp/guards.ts`: `Refusal`, `LIFECYCLE_CMDS`; the web server's request checks import `LIFECYCLE_CMDS` too.
- `src/ui/mcp/scope.ts`: `parseScopeFlags`, `checkGrants`, the scope flags and the grant rule.
