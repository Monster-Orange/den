# Doctor

`den doctor`: collects health rows and prints them. Each domain should export its own rows, and Doctor only lists them. Nothing should import Doctor.

## Decisions

- Doctor sits at the top of the domain map. It may use any domain, through that domain's `index`, and no domain may use it.
- A repo's health rolls up from its services (`rollup.ts`). The rule itself is `src/shared/health/rollup-rule.js`, plain JavaScript that the server also serves to the browser as `/health-rollup.js`, so the page and the CLI never disagree.
- A service with no health check says why it wasn't checked (`notCheckedReason`), instead of showing as healthy.

## Gotchas

- `rollup-rule.js`, `src/ui/server/public/health-fit.js` and `src/ui/server/public/health-rollup.js` stay where they are for now. The server serves them by path, and `scripts/dist-smoke.sh` checks `/health-rollup.js` byte for byte against `rollup-rule.js`. They move once a domain's browser files can be served from `src/<domain>/ui/`.
- Some files outside Doctor still import it through the old paths (for example `src/shared/environment-manager/health.ts` imports `rollup.ts`, and `src/ui/cli/onboard-command.ts` imports `doctor-onboard.ts`). These are among the backward imports the domain map counts, and each has a named fix in its appendix. The old paths are one-line `export *` shims until then.
- `tests/unit/doctor/doctor-route-agents-1742.test.ts` reads `doctor-command.ts` as text, so it names that file's path.
