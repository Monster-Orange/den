# Verify

Den's checks of a project on an environment: the `verify:` block of a repo's manifest, the plan a run would
follow, running it, and the records and answers it leaves. It also keeps imported verdicts from outside
runners and checks that run on a schedule.

## Words

- **module**: one check, named `<layer>/<name>`, of one of the `VERIFY_KINDS` (smoke, integration, synthetic, security, performance).
- **layer**: a group of modules; a layer runs after the layers in its `depends_on`.
- **`VerifyMark`**: what Den can promise about a module's requests (enforced, declared read-only, reads code only, declared by the service).
- **`VerifyPlan`**: exactly what a run would do on one environment, in order, before anything starts.
- **`VerifyScope`**: which modules a plan takes: changed (the default), all, or chosen modules.
- **`Verdict`**: a run's outcome: passed (exit 0), failed (exit 1) or nothing ran (exit 3); blocked is never a pass.
- **latest result**: each module's newest result on an environment, with the commit it ran at.
- **`RunRecord`**: one run's verdict, module states, output tails, and who started and allowed it.
- **imported environment**: an environment named in `verify.environments` that only takes outside runners' verdict files.
- **`Schedule`**: modules that share an environment, a cron, a window and a name, and run on their own.
- **`ScheduleAllow`**: a person's standing Allow for a schedule's plan; it lapses when the plan's hash changes.
- **pin**: a copy of an allowed commit's files that a scheduled command runs from, never the working tree.

## Owns

- `<state>/verify/<project>/latest.json`: latest results by environment, then module.
- `<state>/verify/<project>/runs/<runId>/run.json` and `imports.json`, the newest import per imported environment.
- `<state>/verify/<project>/schedule-allows.json` and `schedule-runs.json`, both 0600.
- `<state>/verify/<project>/pins/`: pinned commit trees made with `git archive`.
- The schema and errors of the manifest's `verify:` block (`verifySchema`, `verifyErrors`).
- The method rule for a run: production sends only GET, HEAD and OPTIONS plus listed write pairs.
- Each environment's answer (failed, nothing, notrun, partly, ready), worst first.

## Never does

- Never imports `src/ui`: its routes and commands live in `src/ui/server/verify-routes.ts`,
  `src/ui/server/verify-schedule-routes.ts` and `src/ui/cli/verify-command.ts`.
- Never runs a timer: the schedule loop's interval lives in `src/ui/server/verify-schedule-routes.ts`.
- Never reads a manifest file: callers hand `readVerifyModules` a parsed `ManifestLike`; reading is `src/shared/manifest`'s.
- Never counts nothing ran as a pass.

## Entry points

- `src/shared/verify/config.ts`: `verifySchema`, `verifyErrors`, `readVerifyModules`, the `verify:` block's schema and a repo's modules.
- `src/shared/verify/changes.ts`: `readLatest`, `moduleChanges`, `realGit`, `globRegExp`, what changed since each module's latest result.
- `src/shared/verify/plan.ts`: `planVerify`, `VERIFY_SCOPES`, `MARK_WORDS`, building the plan a person or agent sees before a run.
- `src/shared/verify/run.ts`: `runPlan`, `httpProbe`, `spawnCmd`, running a plan and its default probes.
- `src/shared/verify/overview.ts`: `verifyOverview`, each environment's answer for the page.
- `src/shared/verify/records.ts`: `recentRuns`, `readRunRecord`, reading kept runs.
- `src/shared/verify/import-run.ts`: `importVerifyRun`, `removeImportedVerifyRun`, `importEnvRefusal`, keeping or removing an outside runner's verdict.
- `src/shared/verify/schedules.ts`: `listSchedules`, `mayRun`, `writeAllow`, `readScheduleSettings`, schedules and their Allows.
