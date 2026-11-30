# Approvals

Held actions: an agent asks for a write, and a person allows or denies it.

## Decisions

- Only a person decides. A decision needs a signed-in browser session
  (`approverAllowed`): a POST from a person's browser with no bearer
  token. An agent's token, a test fixture or an agent's view of the page
  never decides.
- Critical always asks. `criticalWhy` wins over every setting: anything
  touching secrets, deletes or money, and anything that widens what an
  agent may do, is held for a person whatever the install's or project's
  policy says.
- The order of the rest is fixed in `policyFor`: a project's settings beat
  the install's, and watched and favorited targets ask. A blanket policy
  never loosens a write that has a stricter kind of its own; a setting that
  names the write sets it as given. With nothing set, the default is notify.
- Each agent can have at most `MAX_PENDING_PER_ACTOR` asks waiting at
  once. An ask waits a day by default (`DEFAULT_HELD_WAIT_MS`) when no
  wait time is set.

## Gotchas

- The old paths in `src/shared/` and `src/ui/` are one-line shims while
  importers move. A `jest.mock` of an old path does not reach code that
  imports the new one.
- `held-actions.ts` reaches into the CLI and server-agent code to run what
  was allowed, so it imports upward. It is the first file to split when
  forward-only imports are enforced here.
