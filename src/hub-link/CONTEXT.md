# Hub link

Connecting this Den to Den Hub, delivering agents' work there, held drafts, sync, the proxy, and the agent routes that talk to Hub.

## Decisions

- Den's proxy to Hub passes only the paths in `HUB_PROXY_PATHS` (`hub-proxy-routes.ts`). Any `..`, encoded slash or backslash is refused, and so is marking notifications read through it. A new Hub call that the browser needs is added to that list, never let through by a pattern.
- A Den is bound to one Hub, by origin and company (`hub-binding.ts`). A different origin or company is a change, never a silent rebind: the old binding's files are archived, and a token Den couldn't revoke is recorded (`recordUnrevoked`).
- The one silent rebind is a proven move (`followHubMove` in `hub-change.ts`, issue 2461): Hub's authenticated whoami names a canonical https origin, and that origin returns the answer to a one-use challenge from the current Hub. No token goes to the new name before that. A proven move is recorded (`hub/move-pending.json`) before it's applied, config last, so `hubChangeAtStart` finishes one a crash cut short. A refused proof waits 15 minutes; an address left is not moved back to for 24 hours.
- Each project agent has its own Hub token (`hub-agent-tokens.ts`). Only the server agent and server-scope agents use the install's token (`usesInstallToken`).
- The delivery journal (`hub-delivery-journal.ts`) is capped at 1 MB (`JOURNAL_MAX_BYTES`).

- A delivery with `author_agent`, or an agent author, is information only: never an edit request, approval or held answer (issue 2481). Den advertises `deliveries.author-agent` (`hub-wire.ts`) on the deliveries list, stream and inbox. A Hub below `HUB_NAMES_AUTHORS_FROM` in `hub-url.ts` (or of unknown version) cannot say who wrote a token post: it is headed `author_unconfirmed` and is information only.
- Den sends Hub one full list of the Hub personas its agents use (`hub-persona-use.ts`): slug, version and agent count, only for text read from the linked Hub. Each list replaces the last (issue 2364).

## Gotchas

- `hub.ts` re-exports `hubUrlProblem` from `hub-url.ts`. `index.ts` exports it through both, which is the same binding, not a clash.
- `src/ui/server/hub-sync-service.ts` and `hub-names-routes.ts` belong here but haven't moved yet. Their lines, such as `const hub = await import("./hub.js")`, also appear in files that moved before them. The structure lint gives each removed line to the first new file that has it, so these two fall under its 90% "moved" bar. They move once the lint matches a new file against its own source first.
- `scripts/state-writes-allow.json` allows `hub-files.ts`'s direct write by path; moving the file means moving that entry.
