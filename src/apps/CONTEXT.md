# Apps

A project's applications, the apps that embed a Den agent page, and the event feeds an app streams to an
agent.

## Decisions

- An app may frame Den only from an origin listed exactly in Settings. The list starts empty, so nothing can
  embed Den until a person adds an origin.
- Embed keys are short-lived (15 minutes by default) and held only in memory. Den keeps the key's SHA-256,
  never the key.
- Server keys (`den_sk_…`) are also kept as SHA-256 hashes, and they are checked with a constant-time compare.
- Every feed and embed limit (event size, events a minute, streams, kept events) is a Setting with a range,
  so a value out of range can't widen it.
- Adding a feed refuses one whose address (or list address) is this Den itself, so an app can't loop Den's
  own events into an agent. The address is also resolved to tell a local feed from a public one.

## Gotchas

- `src/shared/environment-manager/load-applications.ts` imports from here, so Shared reaches into Apps. It
  predates this folder and needs its own fix.
- `src/ui/server/embed-settings.ts` was already a shim to the shared file. It still points at that path,
  which is now a shim itself.
- The two browser files (`embed-connect.js`, `embed-page.js`) still live in `src/ui/server/public/`. They
  move here (`ui/`) once Den serves a domain's browser files.
- Old paths under `src/shared/` and `src/ui/` are one-line shims. New code imports from `./index.js`.
