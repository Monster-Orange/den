# Coach

The Coach reads how Den's agents work (usage, asks to a person, messages to other agents) and turns what it
finds into findings on the server agent's Coach tab.

## Decisions

- The Coach reads; it never changes anything by itself. A person's Apply in the finding's dialog is the
  approval: the signed-in browser check the bell's Allow uses, in the same request, then the held write is
  created and allowed at once, with no bell row. An agent can't call it. An agent's own change requests
  still wait in the bell.
- Undo puts the persona back exactly as it was, and refuses once the persona has changed since.
- Den builds an Apply's change from the finding itself, never from a stored change. A finding gets a
  change when it names its agent's persona: subagents to Sonnet, or an instruction added (plain asks,
  polling, repeated messages, long ask waits, repeated asks, small asks, passed-on requests), or the
  allow rules the person ticks for refusals. Rotation, transcript size and no-reply findings have none.
- Most findings come from counts against thresholds (`agents.coach.findings`). The model judge only adds
  judged findings on top (repeated asks, asks an agent could decide, requests passed on as its own).
- Judging with a model is off by default, and only the person's own `config/local/user.yml` turns it on: a
  distribution's value is never read. Judging sends short samples to the runtime's model provider, with
  secrets taken out, within a per-run and a per-day token budget.
- A dismissed finding stays dismissed in later runs.

## Gotchas

- `src/shared/usage/sources.ts` and `src/shared/den-config.ts` import from here, so Shared reaches into
  Coach. They predate this folder and need their own fix.
- The Coach tab's browser file still lives in `src/ui/server/public/`. It moves here (`ui/`) once Den
  serves a domain's browser files.

## Daily triage (issue 801)

Off unless `agents.coach.triage` is true in `user.yml` ("Triage new reports daily" in Settings › Agents); an agent turning it on with
`setting_change` waits for the person's Allow. Once a day it sends the Den
agent the numbers of open reports without the `triaged` label (never their text). The agent comments and labels
with `issue_write`, under `agents.issue_writes`; it closes nothing. The last run is in `coach-triage.json`.
