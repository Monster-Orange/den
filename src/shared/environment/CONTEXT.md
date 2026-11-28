# Environment

Loads the per-environment target config (base URLs, auth, timeouts) that the test pillars run against, and
the optional AWS CLI profile for each environment.

## Words

- **`Environment`**: the name of a target such as `local`, `dev`, `staging` or `prod`; the type lives in `src/shared/types`.
- **`EnvironmentConfig`**: one environment's settings, read from `config/environments/<env>.json`.
- **`baseUrls`**: the `web` and `api` URLs of an environment; both are required.
- **auth provider**: `auth0`, `cognito`, `local-jwt` or `none`; each provider has its own required fields.
- **`timeouts`**: per-environment time limits; `timeouts.api` must be a number.
- **`EnvironmentSelector`**: the async loader that reads, validates and caches environment configs.
- **`envSelector`**: the shared singleton `EnvironmentSelector` most callers use.
- **AWS profile**: the AWS CLI profile name mapped to an environment in `config/local/aws-profiles.json`.
- **`Role`**: the browser session role, `admin`, `user` or `beta`, used to name saved auth state files.
- **storageState file**: a saved browser session at `playwright/.auth/<role>-<env>.json`.

## Owns

- Reading and validating `config/environments/<env>.json`: `name` must match the file, `baseUrls.web` and
  `baseUrls.api` must be set, the chosen auth provider must have its fields, `timeouts.api` must be a number.
- The in-memory cache of loaded environment configs and of the AWS profile map.
- The list of known environments in a fixed preferred order (`local` first, `prod` and `production` last).
- Reading `config/local/aws-profiles.json` under the Den root; a missing or broken file gives an empty map.
- The sync lookups Playwright configs need at load time: target env from `E2E_ENVIRONMENT`, the auth file
  path for a role and env, and the web base URL.

## Never does

- Never writes the environment or AWS profile files; `src/scripts/configure-aws-profiles.ts` sets profiles.
- Never logs in or mints browser sessions; the pillars under `src/pillars` do that and only read the path.
- Never resolves paths itself: the Den root comes from `src/shared/paths.ts` (`getDistRoot`).
- Never imports `src/ui` or `src/pillars`; it depends only on `src/shared/types` and `src/shared/paths.ts`.

## Entry points

- `src/shared/environment/env-selector.ts`: `envSelector`, load an environment's validated config, list the
  available environments, or check one exists.
- `src/shared/environment/env-selector.ts`: `EnvironmentSelector`, a loader over another config folder.
- `src/shared/environment/playwright-env.ts`: `resolveEnv`, `resolveAuthPath`, `resolveBrowserBaseUrl`, sync
  helpers for Playwright configs and global setup.
- `src/shared/environment/aws-profiles.ts`: `loadAwsProfiles`, the environment-to-profile map.
- `src/shared/environment/aws-profiles.ts`: `awsProfileEnv`, an `{ AWS_PROFILE }` object to spread into a
  spawned AWS CLI's env.
