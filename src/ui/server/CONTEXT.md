# Web server

Den's web server: one Node HTTP server on the configured port that serves the browser UI and the `/api/*`
routes every other front (the CLI, the MCP server, the browser) shares. It runs the request checks first,
then dispatches to route handlers, and keeps the live state those routes read and change.

## Words

- **route class**: `RouteClass` in `route-classes.ts`, one of `readonly`, `mutating` or `shell-grade`; it decides which checks a route needs.
- **`ROUTES`**: the one table of every route the server dispatches, with its methods and class; `SIGNIN_FREE` lists the routes that never need a sign-in.
- **`Principal`**: who is calling, as the request checks see it: a signed-in person, an agent's token or a test runner.
- **`Via`**: how the request arrived: `loopback`, `edge` (the edge's proved hostname) or `lan`.
- **CSRF token**: the `x-den-csrf` header a signed-in session must send on a mutation.
- **held write**: an agent's change that waits in the `ApprovalQueue` until a person allows it in the browser (`held-actions.ts` says what each one checks and runs).
- **approval ticket**: the secret an anonymous asker reads its own held request back with, sent as `x-den-approval-ticket`; only its hash is kept.
- **audit entry**: an `AuditEntry` for each service exec, test run, sync or held write, naming who asked.
- **request id**: the id a failed request gets in the log and on the error page (`http-errors.ts`); the browser never sees a stack.
- **UI module**: a file in `public/` served at `/<name>` (`UI_MODULES`); the kit's files are served at `/kit/<file>` (`KIT_FILES`), browser libraries at `/vendor/*` (`VENDOR_ASSETS`).
- **asset stamp**: the `?v=<version>` added to every same-origin script and stylesheet URL, so an update is never served from cache.
- **shell**: the top bar and left rail `public/shell.js` draws on every page (`<div id="den-shell" data-page="<id>">`); `header.js` drives it.

## Owns

- The HTTP server and its request flow in `index.ts`: edge proof, `checkRequest`, then `handleRequest` and the per-area handlers (`handleWorkspaceRoutes`, `handleAgentRoutes`, `handleGateRoutes`, `handleHubProxy`, `handleReadonlyRoutes` and the rest, one file per area).
- The route table and its classes (`route-classes.ts`) and the checks every request passes (`request-guard.ts`: Host and Origin allowlist, sign-in, CSRF, agent token bound to its own process via `token-binding.ts`).
- The session cookie's name and shape (`session-cookie.ts`).
- The terminal WebSocket for `/api/sessions/<id>/io` (`websocket.ts`), with no outside WebSocket library.
- Its own files under the state folder: the held-write queue (`held-writes.json`), the audit trail (`audit.jsonl`), the request ledger (`requests.json`), run history, push keys, embed server keys, the app feed and the Hub delivery journals under `hub/`.
- The browser UI in `public/`: one HTML file per page (`index.html`, `agents.html`, `settings.html`, `logs.html`, `services.html`, `edge.html`, `verify.html`, `error.html` and others) and plain ES modules that call `/api/*` with `fetch`; `settings-registry.js` holds every Settings row, `den-kit.js` adapts the UI kit to Den's routes, `den-sw.js` shows push alerts, `i18n/` holds translations.
- Serving static files: pages, UI modules, the kit and vendored libraries from `node_modules` (`ui-assets.ts`), never from a CDN.

## Never does

- Never keeps the terminals itself: agent and shell sessions live in the session host, reached through `src/shared/sessions/client.ts`.
- Never owns the sign-in store: sessions are read and written by `src/shared/web/web-session.ts`.
- Never re-implements an agent or onboarding operation: it calls the same code the CLI runs, in `src/ui/cli/agent-ops.ts`, `src/ui/cli/onboard-reads.ts` and `src/ui/cli/repo-command.ts`.
- From `src/ui/mcp` it imports only `LIFECYCLE_CMDS` (`guards.ts`); `src/shared` never imports this folder.

## Entry points

- `src/ui/server/index.ts`: the server process itself (no exports to speak of); `src/ui/cli/web-command.ts` starts it as its own process.
- `src/ui/server/route-classes.ts`: `ROUTES`, `routeClass`, `SIGNIN_FREE`, the table a new route must be added to.
- `src/ui/server/request-guard.ts`: `checkRequest`, the checks run before any route.
- `src/ui/server/http-helpers.ts`: `sendJson`, `readBody`, `serveFile`, shared by every route file.
- `src/ui/server/ui-assets.ts`: `serveUiAsset`, `sitePage`, `UI_MODULES`, `KIT_FILES`, how the UI's files are served.
- `src/ui/server/approvals.ts`: `ApprovalQueue`, `approverAllowed`, the queue and the rule for who may allow a held write.
- `src/ui/server/engine-stamp.ts`: `readEngineStamp`, `engineWatch`, imported by `src/ui/mcp/server.ts` to tell when the running engine changed.
