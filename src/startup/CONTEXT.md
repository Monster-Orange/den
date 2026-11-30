# Start-up

Builds the command line, the agent-tools server and `den create` from each domain's commands, and starts them. It holds no rules, and nothing imports it.

## Decisions

- The entry files are `cli-main.ts` (the `den` command), `mcp-main.ts` (the agent-tools server on stdio) and `create-main.ts` (`den create`). The command line's parts, one class per layer, are in `cli/`.
- The old entry paths under `src/ui/cli/` are one-line shims that import these files, so every launcher still works unchanged: `bin/den`, `service/install.sh`, the engine's entry lookup, and the start-up items installed Dens already have. Each entry runs at import, with no "am I the main file" check, so the shim starts it.
- The web server's entry (`src/ui/server/index.ts`) stays where it is until it is split. It finds `public/` through its own location, so moving it is a code change, not a move.
- There's no `index.ts`: nothing imports Start-up.

## Gotchas

- `mcp-main.ts` must import the stdout guard before anything else, so nothing writes to stdout ahead of the MCP protocol.
- A test that reads the CLI entry as text names `src/startup/cli-main.ts`. The old path holds only the shim, so a test reading it would pass while checking nothing.
