# Strategies

A small in-memory registry for concerns that vary by install, such as the secrets backend or TLS. Den's own
built-ins register here the same way a plugin would.

## Words

- **strategy**: one way of handling a concern on this machine, described by a `StrategyEntry`.
- **`StrategyEntry`**: `{ id, kind, detect(), capabilities }`, the shape every strategy registers.
- **`kind`**: the concern a strategy serves, such as `"secrets"` or `"tls"`; ids are unique per kind.
- **`id`**: the strategy's name within its kind.
- **`detect()`**: a cheap, side-effect-free check that says whether the strategy can work here, and why not.
- **`DetectResult`**: `{ available, reason? }`, what `detect()` returns.
- **`capabilities`**: the kind's own interface for the strategy, such as a factory or an env injector.
- **`onPath`**: a file-only check that an executable is on `PATH`, so a detect never runs a CLI.

## Owns

- The process-wide map of kinds to strategies, keyed by id, in registration order.
- Register, replace, remove and look up of strategy entries.
- The rule that detection never prompts, never spawns a CLI and never prints a secret: `onPath` only
  checks files.

## Never does

- Never loads plugins; a caller registers each entry with `registerStrategy`.
- Never defines a kind's capabilities: secrets strategies live in `src/shared/secrets/strategies.ts` and
  TLS strategies in `src/shared/edge/tls.ts`.
- Never chooses which strategy is active; callers pick by id.
- Never imports anything outside Node's `fs` and `path`.

## Entry points

- `src/shared/strategies/registry.ts`: `registerStrategy`, add or replace a strategy under its kind.
- `src/shared/strategies/registry.ts`: `getStrategy`, look up a strategy by kind and id.
- `src/shared/strategies/registry.ts`: `strategyIds`, `strategyKinds`, list what is registered (the doctor
  command reports these).
- `src/shared/strategies/registry.ts`: `onPath`, check for a binary without running it.
- `src/shared/strategies/registry.ts`: `StrategyEntry`, `DetectResult`, the types a strategy implements.
