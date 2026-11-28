# Auth

How Den signs test users in to the app under test: it finds their credentials, mints API bearer tokens,
saves browser sessions, and keeps the local-dev sudo password in the secrets backend.

## Words

- **role**: which test user to act as, one of `admin`, `user`, `beta` or `root_admin` (`TestRole`).
- **test account**: an email plus a secrets-backend item for a role, read from `test_accounts` in the org config.
- **credentials**: the email and password for a role, from `E2E_*` env vars first, then the shared test account, then the per-engineer admin file.
- **token provider**: the strategy that mints a bearer token for an environment, picked by `auth.provider`: `auth0`, `cognito`, `local-jwt` or `none`.
- **`MintedToken`**: what a provider returns: access token, expiry in seconds and token type.
- **API token cache**: a minted token saved per role and environment, reused until 5 minutes before it expires.
- **browser session**: a Playwright `storageState` file saved after a headless login, one per role and environment.
- **signed in**: opening `auth.browser.signedInPath` ends on the app origin under that path, not at a login page.
- **sudo ref**: the named secrets ref `sudo` that holds the local-dev sudo password.

## Owns

- Token cache files `api-token-<role>-<env>.json` under the Playwright auth folder, written with mode 0600.
- Saved browser sessions `<role>-<env>.json` in the same folder.
- Reading `config/local/admin-auth-<env>.json`, `config/local/admin-auth.json` and `config/local/auth0-client-secrets.json`.
- The provider table that maps `auth.provider` to a mint function.
- Saving the sudo password to the secrets backend and writing its ref to the person's own config.

## Never does

- Never talks to 1Password, Doppler or env stores itself: it goes through `src/shared/secrets` (`getSecretsProvider`).
- Never imports from `src/ui` or `src/pillars`: the test pillars and the server call into it.
- Never picks the environment itself: it reads it from `src/shared/environment` (`envSelector`).
- The sudo vault helpers never throw on a missing backend or value: they return null or false.

## Entry points

- `src/shared/auth/api-token.ts`: `getApiToken`, a cached bearer token for a role in an environment (API and smoke setup).
- `src/shared/auth/headless-login.ts`: `getCredentials`, `headlessLogin`, resolve a role's login and save a browser session.
- `src/shared/auth/token-refresh.ts`: `refreshAuthIfNeeded`, check a saved session before a test run and renew it if stale.
- `src/shared/auth/auth0-helper.ts`: `Auth0Helper`, Auth0 login helpers for browser fixtures.
- `src/shared/auth/test-accounts.ts`: `TestAccountsConfig`, the shape of `test_accounts` in the org config.
- `src/shared/auth/sudo-vault.ts`: `sudoVaultStatus`, `saveSudoToVault`, `readSudoFromVault`, the server's sudo password store.
- `src/shared/auth/token-providers/index.ts`: `mintAccessToken`, mint a token with the environment's provider.
