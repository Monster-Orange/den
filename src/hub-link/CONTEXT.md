# Hub link

Connecting this Den to Den Hub, delivering agents' work there, held drafts, sync, the proxy, and the agent routes that talk to Hub.

## Decisions

- Den's proxy to Hub passes only the paths in `HUB_PROXY_PATHS` (`hub-proxy-routes.ts`). Any `..`, encoded slash or backslash is refused, and so is marking notifications read through it. A new Hub call that the browser needs is added to that list, never let through by a pattern.
- A Den is bound to one Hub, by origin and company (`hub-binding.ts`). A different origin or company is a change, never a silent rebind: the old binding's files are archived, and a token Den couldn't revoke is recorded (`recordUnrevoked`).
- Each project agent has its own Hub token (`hub-agent-tokens.ts`). Only the server agent and server-scope agents use the install's token (`usesInstallToken`).
- The delivery journal (`hub-delivery-journal.ts`) is capped at 1 MB (`JOURNAL_MAX_BYTES`).

## Gotchas

- `hub.ts` re-exports `hubUrlProblem` from `hub-url.ts`. `index.ts` exports it through both, which is the same binding, not a clash.
- `src/ui/server/hub-sync-service.ts` and `hub-names-routes.ts` belong here but haven't moved yet. Their lines, such as `const hub = await import("./hub.js")`, also appear in files that moved before them. The structure lint gives each removed line to the first new file that has it, so these two fall under its 90% "moved" bar. They move once the lint matches a new file against its own source first.
- The old paths in `src/shared/`, `src/shared/hub/`, `src/ui/server/` and `src/ui/cli/` are one-line `export *` shims. The 21 that were already shims (`src/shared/hub-*.ts`, listed in `scripts/shims.json`) now point here directly. The new ones aren't in `scripts/shims.json`, because importers still use them. They come out in a later PR.
- `scripts/state-writes-allow.json` allows `hub-files.ts`'s direct write by path; moving the file means moving that entry.
