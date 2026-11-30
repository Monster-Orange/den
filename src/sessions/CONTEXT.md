# Sessions

Terminal sessions: the session host that owns every pty, its socket
protocol, and the terminal routes and pages built on it.

## Decisions

- One session host per install, apart from the web server. It listens on
  `sessions.sock` in the state folder and holds every pty, so terminals and
  agents keep running while the web server restarts.
- The host's code id is a hash of every file the host imports, walked from
  `HOST_ENTRY`. A host whose id, Den version or pty module differs from
  what is installed is stale, and refreshing it stops the host and the
  terminals it holds.
  So any change to a file in that graph, a move included, makes the
  running host stale once.
- Each session keeps `DEFAULT_SCROLLBACK_BYTES` (2 MB) of output for a
  viewer that attaches later.

## Gotchas

- `HOST_ENTRY` is a path from the engine root. It must name the real host
  file, never a shim, or the id would hash the shim instead of the host.
- The old paths in `src/shared/` and `src/ui/` are one-line shims while
  importers move. A `jest.mock` of an old path does not reach code that
  imports the new one: `tests/unit/cli-tabs.test.ts` mocks the tabs module
  at its new path for that reason.
- `session-routes.ts` also serves agent rows. That half belongs to Agents
  and moves there in its own change.
- The page files (`term-pane.js`, `terminals-list.js` and the rest) still
  live in `src/ui/server/public/`. They move to `ui/` here once Den serves
  a domain's browser files from its own folder.
