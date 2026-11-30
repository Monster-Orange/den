# Edge

The local edge: the proxy in front of every service, its names and addresses, TLS, and the web server's own URL.

## Decisions

- The index is the domain's face for other domains: config, types, rendering, runtime, proof, key folders, address checks, exposure, the web URL and dialling. The CLI commands and the routes are not in it. Their callers import them directly, so a library importer never pulls in CLI or route code.
- The old paths under `src/shared/edge/`, `src/shared/web/`, `src/shared/`, `src/ui/cli/` and `src/ui/server/` are one-line shims left by the move. New code imports from `src/edge/`. The shims go in a later PR, once no open PR imports the old paths.
- The edge page's scripts (`edge-page.js`, `address-card.js`) stay in `src/ui/server/public/` for now. The server serves pages from that folder only.

## Gotchas

- A test that mocks one of these modules must mock its `src/edge/` path. The moved files import each other by their new paths, so a mock of an old shim path never applies to them.
- Dial 127.0.0.1, never localhost: Node resolves localhost to ::1 first, where another program can answer. The lint rule in `.eslintrc.json` enforces it.
