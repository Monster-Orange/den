# Web

The rules and files behind Den's own web server: its address, how Den's code dials it, the secret that proves
a caller is the OS user, browser sign-in sessions, the owner's GitHub identity and the server's log file.

## Words

- **`web.url`**: this install's one address for people, set in `config/local/user.yml`; a loopback name is never accepted.
- **loopback name**: `localhost`, `*.localhost`, `::1`, `127.*` or `0.0.0.0`, which mean this machine only (`isLoopbackName`).
- **dial target**: where Den's own probes and calls reach the server, the address `DEN_BIND_HOST` binds, never `localhost` (`webProbeTarget`, `denWebBase`).
- **`web.secret`**: 32 random bytes in the state dir, mode 0600; reading it proves the caller is the OS user.
- **person token**: `den_pt_` plus an HMAC of the OS user under `web.secret`, sent as a bearer token by the CLI.
- **login code**: a one-time sign-in code `v1.<nonce>.<expiry>.<mac>`, valid for `web.login_link_ttl`, carried in a login link.
- **session**: an opaque random id in the `den_session_<port>` cookie; its record is keyed by an HMAC of the id, and it lasts until sign-out.
- **`WebSessionStore`**: the store of session records in `web-sessions.json`, guarded by `web-sessions.lock`.
- **web owner**: the owner's GitHub identity, `github:<numeric id>` plus login, in `web-owner.json`; no token is kept.
- **approve key**: a second secret only the signed-in page holds, sent as `x-den-approve-key` to approve an agent's change; the session keeps only its hash.
- **`WebAuthConfig`**: the `web.*` sign-in settings read from user.yml and the distribution config (`readWebAuthConfig`).

## Owns

- `<state dir>/web.secret`, created and rotated here (`ensureWebSecret`, `rotateWebSecret`).
- `<state dir>/web-sessions.json` and its lock file.
- `<state dir>/web-owner.json`.
- Writing `web.url` into `config/local/user.yml` (`setWebUrl`, `migrateWebUrl`).
- The web log path `<state>/logs/<cli>/web.log` and which line kinds always reach it, passed through `redactSecrets`.
- Minting and checking login codes, and the auth headers the CLI sends (`cliAuthHeaders`).

## Never does

- Never imports from `src/ui`: the server, CLI and MCP code call into it.
- Never mints agent tokens: those come from `src/shared/actor-token.ts`; this folder only forwards them.
- Never stores a cookie value or a GitHub token on disk.
- `web-url-check.ts` imports nothing, so it can run outside any distribution.

## Entry points

- `src/shared/web/web-url.ts`: `readWebUrl`, `setWebUrl`, `requireWebUrl`, `publicLink`, read and set the install's address.
- `src/shared/web/web-url-check.ts`: `checkWebUrl`, `isLoopbackUrl`, validate an address with no imports.
- `src/shared/web/web-dial.ts`: `denWebBase`, `webProbeTarget`, the base URL Den's code uses to reach its server.
- `src/shared/web/web-secret.ts`: `cliAuthHeaders`, `verifyPersonToken`, `WebSecretStore`, prove the OS user to the server.
- `src/shared/web/web-session.ts`: `WebSessionStore`, `mintLoginCode`, `checkLoginCode`, `readWebAuthConfig`, browser sign-in.
- `src/shared/web/web-owner.ts`: `readWebOwner`, `writeWebOwner`, `clearWebOwner`, the linked owner identity.
- `src/shared/web/web-log-file.ts`: `webLogWriter`, `webLogPath`, the server's log file writer.
