# Dev metrics

Dev metrics is Den's own command telemetry: one JSON line per CLI or web run, kept on this machine, and shipped only when the person opts in. It also reads those lines back to spot an agent polling a command.

## Words

- **event**: one telemetry record, named `devtool.<product>.invocation` or `devtool.<product>.failed`; dimensions ride as fields, never in the name.
- **invocation**: one user-started run of a command, recorded by `recordInvocation`.
- **failure**: a run that failed, recorded by `recordFailure` with an error class as `reason`, never a message.
- **surface**: where the run came from, `cli` or `ux`.
- **events file**: `<repo root>/.dev-metrics/events.jsonl`, the local buffer every event is appended to.
- **share**: the opt-in, `metrics.share: true` exactly, in `config/local/user.yml`; without it nothing leaves the machine.
- **envelope**: the Sentry envelope text built from one record (`buildEnvelope`).
- **detached sender**: a short-lived child process that ships the envelope after the CLI exits (`shipFromDetachedSender`).
- **cwd field**: where the command ran, relative to the distribution root, or `outside`; never an absolute or home path.
- **polling loop**: one command from one place run more than `POLL_LIMIT` times in a `POLL_WINDOW_MS` window (`PollingLoop`).

## Owns

- The `.dev-metrics/events.jsonl` line format and appending to it.
- The rule that shipping needs the opt-in, and that `CI=true` or `DEV_METRICS_DISABLED=1` stops shipping but still writes the line.
- Fail-open behaviour: recording never throws and never blocks the caller; a ship is bounded by a timeout.
- Reading the tail of the events file for `doctor`'s polling warnings (`readTailLines`, `findPollingLoops`).

## Never does

- Never imports `src/ui`: the CLI and web server call it (`src/ui/cli/index.ts`, `src/ui/server/index.ts`).
- Never records raw argv, flag values or error messages; callers pass registered command names and error classes.
- Never reads Den's org config through `src/shared/den-config.ts`; it reads only `metrics.share` from `config/local/user.yml`.
- `polling.ts` never sends anything; it only reads the local file.

## Entry points

- `src/shared/dev-metrics/emit.ts`: `recordInvocation`, one invocation event.
- `src/shared/dev-metrics/emit.ts`: `recordFailure`, one failure event.
- `src/shared/dev-metrics/emit.ts`: `startTimer`, elapsed milliseconds for `durationMs`.
- `src/shared/dev-metrics/emit.ts`: `shipFromDetachedSender`, makes the CLI ship from a detached process.
- `src/shared/dev-metrics/emit.ts`: `eventsFile`, the path of the local events file.
- `src/shared/dev-metrics/polling.ts`: `pollingWarnings`, the polling-loop lines `doctor` prints.
- `src/shared/dev-metrics/polling.ts`: `readTailLines`, the last bytes of a file as whole lines.
