# Notifications

The bell, the alerts it raises in a tab, and web push to a person's devices.

## Decisions

- The bell is one file per install, `notifications.json`, capped at
  `MAX_NOTIFICATIONS` (500). Every write takes a directory lock beside it
  (`notifications.json.lock`, holding a pid and a nonce). A lock whose
  process has gone is taken back, so a crash never wedges the bell.
- Web push signs with one VAPID key per install, made on first use and
  kept in the state folder (`push-vapid.json`, written private). The
  install keeps its newest `MAX_SUBSCRIPTIONS` (20) device subscriptions;
  a 21st drops the oldest.
- A held action's bell row is found by its subject prefix
  (`record:held-`, `record:held-lapsed-`, `record:held-lost-`). Those
  prefixes are stored in people's bell files: renaming one orphans old
  rows.

## Gotchas

- The old paths in `src/shared/` and `src/ui/` are one-line shims while
  importers move. `src/ui/server/alerts.ts` was already a shim to
  `src/shared/alerts.ts`, so it is now a shim of a shim until both go.
- A `jest.mock` of an old path does not reach code that imports the new
  one.
- The page files (`alerts.js`, `bell.js`, `alert-sounds.js`, `den-sw.js`)
  still live in `src/ui/server/public/`. They move to `ui/` here once Den
  serves a domain's browser files from its own folder.
