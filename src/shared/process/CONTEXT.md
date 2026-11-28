# Processes

How Den starts, watches, stops and logs the OS processes behind services and agent jobs: spawning with streamed output, detached daemons, process groups checked before any signal, and size-capped service logs.

## Words

- **daemon**: a service spawned detached as its own process group leader, writing to its log through an inherited `O_APPEND` fd, so it outlives Den.
- **service log**: a daemon's output at `<state>/logs/<repo>/<service>.log` (`getServiceLogPath`).
- **rotated generation**: the one kept copy of a log's tail, `<name>.log.1`, made by copy then truncate-to-zero.
- **`RecordedProcessGroup`**: what `up` keeps for a detached leader: its `pgid`, its start time and, on Linux, its start ticks and boot id.
- **`GroupState`**: a recorded group now: `ours` (with its members), `gone`, or `reused` by another process.
- **`StopGroupOutcome`**: how a stop ended: `stopped` (by SIGTERM or SIGKILL), `gone`, `reused`, `survived` or `error`.
- **legacy record**: a daemon record with no pgid; `adoptLegacyProcess` decides what it means, by port first, then by pid and command tokens.
- **job**: a process under an agent's session whose command matches the runtime's `jobPattern`, such as a background gate or dev server.
- **`PS_MAX_BUFFER`**: the 32 MiB cap on a synchronous `ps` read, so a large process table doesn't fail with ENOBUFS.

## Owns

- Spawning: `spawnStreaming` (piped, ANSI stripped, line by line), `spawnDaemon` (detached, `tail -F` streams the log back) and `spawnInteractive` (inherited TTY).
- The service log tree under the state dir, its 0700/0600 modes, and log rotation that never moves the inode a daemon writes to.
- Checking a recorded process group is still the one that was started before signalling it: SIGTERM, a grace period, then SIGKILL, re-checked before each signal.
- Reading the process table (`ps`, `lsof` and Linux `/proc`; legacy adoption runs them under `LC_ALL=C`), and finding an agent's jobs in it.
- Showing a job's command to a person: the command it evals, secrets redacted, one line, at most `JOB_COMMAND_MAX` characters.

## Never does

- Store daemon records or process group records: `src/shared/environment-manager/service-runner.ts` and `src/shared/gates/store.ts` keep them.
- Signal anything while adopting a legacy record: `legacy-adopt.ts` only reads and reports.
- Rotate by renaming a live log, or let a rotation failure stop a service: rotation is best effort.
- Import anything from `src/ui`.

## Entry points

- `src/shared/process/spawn-streaming.ts`: `spawnStreaming`, runs a command and streams its output lines, or starts it as a daemon.
- `src/shared/process/spawn-streaming.ts`: `getServiceLogPath`, the log file for a repo's service.
- `src/shared/process/process-group.ts`: `recordProcessGroup`, the record to keep for a just-spawned leader.
- `src/shared/process/process-group.ts`: `stopProcessGroup`, stops a recorded group without signalling a reused pid.
- `src/shared/process/legacy-adopt.ts`: `adoptLegacyProcess`, decides whether an old record's service is still running.
- `src/shared/process/log-rotation.ts`: `sweepLogs` and `makeLogsPrivate`, caps every service log and tightens their modes.
- `src/shared/process/jobs.ts`: `jobCommandOf`, a job's command as a person is shown it.
