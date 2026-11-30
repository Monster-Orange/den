# Coach

The Coach reads how Den's agents work (usage, asks to a person, messages to other agents) and turns what it
finds into findings on the server agent's Coach tab.

## Decisions

- The Coach reads; it never changes anything by itself. Apply on a finding asks for the change as a held
  write, and nothing changes until a person allows it in the bell.
- Den builds an Apply's change from the finding itself, never from a stored change. Today one kind has a
  change: a persona's subagents move to Sonnet.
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
- Old paths under `src/shared/coach/` and `src/ui/` are one-line shims. New code imports from `./index.js`.
