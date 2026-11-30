# Test installs

Throwaway Dens for tests and test beds, and the test people who sign in to them.

## Decisions

- A test install is proven by several marks together, never one: the install-time mark (`create --test-bed`, or `web.test_install: true`), the launcher's flag, a state folder that isn't the default one, and no owner (`testInstallBinding`, `claimAtBirth`). Any one missing refuses it.
- Setup grants and the setup secret are single-use. Spending one writes a marker on disk, so a replay fails even after a restart.
- The test operator acts only on test beds (`testBedOnly`). Server-scope agents are never in its list.
- `test-person-cli.ts` is the CLI command (`--test-person`). It took the `-cli` name because `test-person.ts` already held the shared rules.

## Gotchas

- `test-install-birth.ts` works out `BORN_AS_TEST_INSTALL` when it's imported: it reads the profile and the state folder. `index.ts` leaves it out, so importing the index runs no such check. Import that file by its own path.
- The old paths in `src/shared/` and `src/ui/` are one-line `export *` shims, so importers keep working. They come out in a later PR. Remove them before `.arch-ratchet.json` lists domains, because `shared` may not import a domain.
