# Sign-in

Who is calling Den, and what lets them in: the person in a browser, an agent with its actor token, or a process on this machine.

## Decisions

- The index is the domain's face for other domains: the identity and token pieces (actor token, owner, web secret, sessions, codes, peer process). The request guard, the route classes and the sign-in routes are not in it. The server imports them directly, so an importer of the identity pieces never pulls in route code.

## Gotchas

- A test that mocks one of these modules must mock its `src/sign-in/` path.
- `auth/token-injection.ts` runs inside the browser (page.evaluate), so it stays out of the main typecheck, by its new path in `tsconfig.typecheck.json`.
