# Gates

The machine-wide queue for heavy test runs: who may run a cpu or browser suite now, on this machine or on a
test box, and the guards around those runs. One slot store per machine user serves every install and repo,
with no running Den needed.

## Words

- **slot**: a place to run one heavy test; an ask is a waiter until granted, then a holder until released.
- **`GateKind`**: `"browser"` or `"cpu"`; each kind waits in its own line, first come within it.
- **`GateEntry`**: one holder or waiter in the store, with its label, pid, estimate and priority.
- **`GateStore`**: the slot store's one reader and writer, under its lock.
- **priority run**: a release run a person waits on; it goes to the front of its kind's line but never passes a holder.
- **take back**: freeing a slot whose processes are gone or whose lease lapsed; a live holder is never pre-empted.
- **overrun**: a holder past its estimate plus the margin; flagged, never stopped.
- **box**: a test machine set up in `boxes` that adds browser slots beside this machine's own.
- **runner token**: a `den_gr_` token that lets a CI job in a VM ask for, renew and release a slot over HTTP.
- **runner entry**: a setting that lets one repo's CI jobs run on one box.
- **throwaway**: a container a gate run starts, labelled `den.ephemeral`, removed when its slot ends.
- **class**: a priority class from `class_order` and `class_map`, with an optional window for long runs.

## Owns

- The slot directory (`DEN_GATE_DIR`, else a per-user state folder): `slots/<id>.json`, `settings.json`,
  `events.jsonl`, `leftovers.json`, `dropped.json` and the `lock/` folder.
- `boxes-state.json`: what the last check of each box found.
- `<state>/gate/runner-tokens.json` (0600): only each runner token's sha256, never the token.
- The queue order, grant, hold (load, memory, swap) and overrun rules in `rules.ts`, as pure functions.
- The box guard (`pw-guard.ts`, `own-ports.ts`): which host:ports a box's browser may load.
- Stopping what a run left in its own process group once its slot ended, and sweeping orphaned throwaway containers.
- The visual-reference record (`visual-env.json`) and the per-box browser reads it is matched against.

## Never does

- Never imports `src/ui`: routes, the CLI and MCP tools live in `src/ui/server`, `src/ui/cli` and `src/ui/mcp`.
- Never decides which HTTP routes a runner token reaches: `src/ui/server/request-guard.ts` does.
- Never reads a secret itself: the box runner App key comes through a provider typed in `src/shared/secrets`.
- Never records or reads process groups itself: it uses `src/shared/process/process-group.ts`.
- Never takes a box check on a timer: a box is read only when a slot on it is about to be given.

## Entry points

- `src/shared/gates/store.ts`: `GateStore`, `gateDir`, `gateLocked`, `checkGatePatch`, the store, its folder, its lock and the settings check callers use to ask, release and change settings.
- `src/shared/gates/rules.ts`: `GATE_DEFAULTS`, `gateWorkers`, `expectedStart`, `overrun`, the defaults and queue sums the CLI and server show.
- `src/shared/gates/view.ts`: `gateView`, `gateBoxesView`, the queue as the web page, MCP tools and `gate status --json` show it.
- `src/shared/gates/browser-container.ts`: `browserSlotCheckOn`, `browserSlotRefusal`, whether a browser ask must name a container browser, and the refusal when it doesn't.
- `src/shared/gates/boxes.ts`: `checkBox`, `boxCouldServe`, validating a box and asking whether it could serve a run.
- `src/shared/gates/ephemeral.ts`: `ThrowawaySweeper`, `cleanRun`, `realDocker`, removing a run's throwaway containers.
- `src/shared/gates/runner-tokens.ts`: `RunnerTokens`, `RUNNER_TOKEN_PREFIX`, making, checking and revoking runner tokens.
- `src/shared/gates/settings-set.ts`: `checkGateSettingsSet`, `runGateSettingsSet`, the held write an agent uses to change gate settings.
