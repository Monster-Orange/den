# Sessions

Den's terminal sessions: one detached session host per distribution owns every PTY and serves them on a unix socket, so the CLI and the web server can restart while sessions keep running. This folder holds the host, its wire protocol, its client, and the `den-pty` session backend built on them.

## Words

- **session host**: the detached process (`SessionHost`, started by `runSessionHost`) that owns every PTY, at `<state>/sessions.sock` (0600).
- **session**: a program run in a PTY with a name, cwd, argv and a whole env; its record and scrollback outlive it until forgotten.
- **session name**: `<dist>-<workspace>:<name>`; the distribution prefix keeps two distributions apart, the workspace part scopes a list.
- **`SessionBackend`**: the contract a backend meets (start, list, attach, write, resize, signal, scrollback); `den-pty` is the built-in one.
- **attachment**: one client's view of a session: the scrollback replay, then live output, exit and size events.
- **scrollback**: a session's newest output (2 MB by default) in a `ScrollbackRing`, kept in `<state>/sessions/<id>.log`.
- **session pool**: the cap a start counts against, `agents` or `sessions`.
- **session env**: what `buildSessionEnv` builds from an allowlist and named layers; nothing is inherited, and a person's credential never gets in.
- **host code id**: a hash of the files reached from `host.ts` by relative imports, compared to tell whether a running host is stale after an update.
- **host refresh**: restarting a stale host at the web server's start, waiting for agents mid-turn, with its progress in `<state>/host-refresh.json`.
- **bell**: output asking for attention (BEL, OSC 9, OSC 777;notify), found by `BellScanner`; an `OSC 7501` sequence carries a status (`idle`, `working`, `done`, `blocked`, `error`).
- **terminal report**: input that is only the terminal answering the program (focus, cursor place, colours), which doesn't count as a person answering.

## Owns

- The host's socket, its start lock (`sessions.lock`), session records (`sessions/<id>.json`, with no argv or env) and scrollback logs (`sessions/<id>.log`).
- The wire protocol: version 1, newline-delimited JSON, terminal bytes base64, with a 16 MiB line cap.
- Loading the native PTY module (`@lydell/node-pty`) and saying why it can't when it is missing.
- Stopping a session the way closing its terminal does: HUP, then KILL after a grace.
- The host refresh state file and the line an agent cut mid-turn gets as its next input.

## Never does

- Know about agents, personas or runtimes: no file here imports from `src/shared/agents`; a runtime's env comes in as input to `buildSessionEnv`.
- Log or store a session's env or argv, or the input written to it.
- Import anything from `src/ui`: the CLI and the web server are its clients.

## Entry points

- `src/shared/sessions/client.ts`: `connectHost`, `ensureHost` and `HostError`, talk to the host (starting it when none answers).
- `src/shared/sessions/host.ts`: `runSessionHost`, runs the session host process.
- `src/shared/sessions/paths.ts`: `sessionPaths`, where the host's socket, lock, records and logs are.
- `src/shared/sessions/names.ts`: `sessionName`, `parseSessionName` and `inWorkspace`, build and read session names.
- `src/shared/sessions/env.ts`: `buildSessionEnv`, the whole env a session starts with.
- `src/shared/sessions/stop.ts`: `stopSession`, stops a session as closing its terminal would.
- `src/shared/sessions/host-refresh.ts`: `refreshSessionHost` and `stopHost`, replace a host that runs old code.
- `src/shared/sessions/types.ts`: `SessionInfo`, a session as a backend lists it.
