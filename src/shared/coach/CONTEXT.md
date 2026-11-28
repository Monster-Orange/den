# Coach

The Coach reads this Den's own agents' transcripts over a window and turns the counts into findings a person can act on. A counted run calls no model; judging, when a person turns it on, sends short redacted samples to the cheap model.

## Words

- **run**: one Coach pass over this Den's agent records for one window, saved as a `CoachReport`.
- **window**: the days a run reads (`CoachWindow`, from `agents.coach.window_days`).
- **breakdown**: the per-agent rows of counts (`CoachAgentRow`), using the usage report's metric names, each with a `_per_day` form.
- **finding**: a `CoachFinding` with a kind, its agent, its evidence and a proposal; its id is `<kind>:<agent id>`, so later runs find the same finding.
- **counted finding**: a kind tripped by thresholds alone (`subagent_opus`, `polling`, `no_rotation`, `denials`, `transcript_size`, `ask_r12`, `ask_wait`, `msg_repeat`, `msg_no_reply`).
- **judged finding**: a kind the model decides (`repeat_ask`, `trivial_ask`, `relay`), off unless `agents.coach.judge.enabled`.
- **asks**: an agent's `ask_human` and `AskUserQuestion` calls, its sends to other agents and the messages it received, mined by `mineAsks`.
- **dismissal**: a person's record that a finding is set aside, until Undo takes it back.
- **Apply**: a finding's proposal as a held write (`CoachApply`, a `persona_update`); nothing changes until a person allows it.
- **apply link**: the stored pairing of a finding id with its held write id, read back as `waiting`, `applied`, `denied` or `failed`.
- **judge spend**: the tokens judging used, checked against `budget_tokens` before each call.

## Owns

- The `agents.coach` settings shape, its defaults and its checks (`COACH_DEFAULTS`, `FINDING_DEFAULTS`, `JUDGE_DEFAULTS`, `checkCoachConfig`).
- `<state>/coach/latest.json` and `<state>/coach/runs/`, pruned to `keep_runs`.
- `<state>/coach/dismissed.json`, `<state>/coach/applies.json` and `<state>/coach/judge-spend.json`, all written 0600.
- Building a finding's Apply in code from its kind, persona and project, never trusting a stored one.
- Running the runtime CLI for judging in print mode, with texts passed through `redactSecrets` again first.

## Never does

- Never imports `src/ui`: the CLI command and the HTTP routes live in `src/ui/cli/coach-command.ts` and `src/ui/server/coach-routes.ts`.
- Never creates or decides a held write; the server's approvals do that, and the Coach only keeps the link.
- Never reads transcripts itself for tokens: it goes through a `UsageSource` from `src/shared/usage`.
- Never lists agents on its own terms: records and conversations come from `src/shared/agents`.

## Entry points

- `src/shared/coach/run.ts`: `runCoach`, one full run (breakdown, findings, optional judging) saved under the state dir.
- `src/shared/coach/store.ts`: `readCoachReport`, the latest run or null.
- `src/shared/coach/findings.ts`: `openFindings`, `dismissFinding`, `undismissFinding`, `readDismissals`, the open list and dismiss/Undo.
- `src/shared/coach/findings.ts`: `coachApplyFor`, the held write that would apply a finding.
- `src/shared/coach/applies.ts`: `linkApply`, `applyLinkOf`, `applyStateOf`, `applyViewOf`, a finding's held write and its state.
- `src/shared/coach/settings.ts`: `checkCoachConfig`, `COACH_DEFAULTS`, the checked `agents.coach` settings.
- `src/shared/coach/asks.ts`: `mineAsks`, a transcript's asks and agent messages, used by the usage sources.
