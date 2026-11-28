# Live checks (the release gate)

One live check per issue, `gate/<issue>.mjs`, that proves that issue's clauses against a running Den (a bed) by
its URL and its CLI. A harness on the release bed loads every file here on each dev tag and reports PASS or FAIL
per clause.

## Words

- **live check**: a module `gate/<issue>.mjs` exporting `issue`, `clauses`, `setup`, `run`, `expect`, and optionally `teardown`, `matrix`, `timeoutMs`, `readOnly`, `items`.
- **bed**: the running Den a check acts on, reached only through `ctx`.
- **clause**: one sentence of the issue, as the issue words it, that `expect` answers exactly once.
- **row**: one answer from `expect`: `{ clause, ok, skip?, detail?, evidence? }`.
- **skip**: why a row was not run (`ok: null`): `"person"` for a person's own act, or `"needs-<thing>"` for what the bed lacks.
- **matrix**: browsers and widths; `run` is called once per cell and `expect` gets `[{ cell, result }]`.
- **`readOnly`**: the check changes nothing in Den, so the bed may run it beside other read-only checks.
- **`items`**: the release items whose clauses a check proves, its own issue first, on one source line the bed reads.
- **`ctx`**: what the harness passes in: `url`, `hostUrl`, `cli`, `api`, `fetch`, `page`, `shot`, `evidence`, `agent`, `hub`, and more.
- **evidence**: screenshots and files a check writes through `ctx.shot` and `ctx.evidence`, named in its rows.
- **fixture project**: a project a check makes as the fixture person and always removes (`withFixtureProject`).

## Owns

- The check modules, one per issue, each naming the clauses it proves.
- The shared helpers in `gate/lib/`: reading CLI `--json` output, masking tokens, and fixture projects.
- Throwaway state a check makes under its own names (temp folders such as `gate715-*`, fixture projects, stub agents), removed in `teardown`.

## Never does

- Never imports Den's code: the modules import only Node built-ins and `gate/lib/`.
- Never runs itself: the bed's harness loads `gate/<issue>.mjs`; `gate/lib/` is never run as a check.
- Never reads a CLI's text by position: it hands the whole result to `readJson` or `doctorChecks`, enforced by `tests/unit/test-infra/gate-cli-json-840.test.ts`.
- Never writes from a check marked `readOnly`, enforced by `tests/unit/test-infra/gate-readonly-modules.test.ts`.
- Never presses a person's decision: such a clause is a row with `skip: "person"`.
- Never checks its own shape: `scripts/gate-shape.mjs` does, and `scripts/gate-evidence.mjs` turns a bed verdict into a pull request's evidence block.

## Entry points

- `gate/<issue>.mjs` (for example `gate/715.mjs`): `issue`, `clauses`, `setup`, `run`, `expect`, `teardown`, the check the bed's harness loads.
- `gate/lib/read-json.mjs`: `readJson`, parses a `ctx.cli` result's `--json` output and throws on a bad exit code or non-JSON.
- `gate/lib/read-json.mjs`: `doctorChecks`, the rows of `doctor --json`, throwing when there are none.
- `gate/lib/read-json.mjs`: `maskTokens`, hides bearer tokens, secrets and long opaque strings in text a check reports.
- `gate/lib/fixture-project.mjs`: `withFixtureProject`, makes a project, runs the check against its slug, then deletes it.
