# Health rollup

One rule for a repo's health from its services' checks, shared by the server, the CLI, the MCP tools and the
browser, plus the plain words for why a service has no health verdict.

## Words

- **`HealthSignal`**: one service's check: `ok` true (up), false (down or failing) or null (not checked).
- **`RepoState`**: a repo's state: `down`, `degraded`, `ok` or `unknown`.
- **entry service**: the service marked `isEntrypoint`, else the one named like the repo, else the only one.
- **down**: the entry service is down.
- **degraded**: another checked service is down.
- **unknown**: nothing is checked, or a check is still `awaiting` an answer; never green.
- **redirect**: a check that answered with a redirect; counted on its own, neither up, down nor unchecked.
- **`RepoRollup`**: a repo's state, entry, down services and counts of checked, unchecked, awaiting and redirected.
- **`STATE_RANK`**: the sort rank: down, degraded, ok, then unknown.
- **not-checked reason**: the sentence a service row with no verdict carries, saying why.

## Owns

- The rollup rule in `rollup-rule.js`, a plain ES module with no imports so the browser can load it too.
- The typed wrapper `rollup.ts` for TypeScript callers.
- The words a rollup is described with (`describeRollup`) and the repo order (`compareRepos`).
- The not-checked sentences: no manifest, remote with no check, not deployed, or no health check.

## Never does

- Never runs a health check: `src/shared/environment-manager/health.ts` probes and calls `rollupRepo`.
- Never serves the browser copy itself: `src/ui/server/ui-assets.ts` maps it, and `src/ui/server/public/health-rollup.js` re-exports it.
- Never imports `src/ui`.

## Entry points

- `src/shared/health/rollup.ts`: `rollupRepo`, one repo's rollup from its signals, used by environment health and the MCP views.
- `src/shared/health/rollup.ts`: `RepoRollup`, `HealthSignal`, `RepoState`, the typed shapes.
- `src/shared/health/rollup.ts`: `describeRollup`, `compareRepos`, `STATE_RANK`, words and ordering for rows.
- `src/shared/health/rollup-rule.js`: `rollupRepo`, `compareRepos`, the same rule as the browser loads it (served as `/health-rollup.js`).
- `src/shared/health/not-checked.ts`: `notCheckedReason`, why a service has no verdict, used by the web server and MCP views.
