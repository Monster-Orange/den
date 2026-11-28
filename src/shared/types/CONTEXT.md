# Shared types

The TypeScript types many Den folders share: target environments, test pillars and results, the repo
manifest (`.den.yml`), the service catalog and the workspaces file. It is types only, with no runtime code.

## Words

- **`Environment`**: a target name: `local`, `dev`, `sandbox`, `staging`, `beta`, `prod` or `production`.
- **`EnvironmentConfig`**: one environment's base URLs, auth settings and timeouts.
- **`AuthConfig`**: which provider (`AuthProviderName`: `auth0`, `cognito`, `local-jwt`, `none`) mints test tokens, with its settings.
- **`Pillar`**: a kind of test run: `synthetic`, `integration`, `performance`, `smoke`, `journeys`, `security` or `suites`.
- **`RawManifest`**: the parsed top-level shape of a repo's `.den.yml` or `.den.json`.
- **`ServiceManagementConfig`**: one service's per-environment commands, logs, health, URLs, links, `depends_on` and `runs`.
- **`ServiceHealthConfig`**: how a service's health is checked: `http`, `shell` or `container`.
- **`LogSource`**: where a service's logs come from: `process`, `shell` or `cloudwatch`.
- **`ServiceCatalog`**: repos keyed by name, each with a `gh` slug or a git `remote`.
- **`WorkspaceConfig`**: one workspace (project) and its services and settings.
- **`WorkspaceServiceEntry`**: a service in a workspace, `dev-managed` (your own checkout) or `managed` (cloned by Den), with `autostart`.
- **`WorkspacesFile`**: the `active` list, the `focus` workspace and every `WorkspaceConfig`.
- **`ResolvedService`**: a service worked out at runtime (address, repo, subsystem, path, branch, mode); never saved.

## Owns

- The shape of the repo manifest as Den reads it, down to each section (`smoke`, `performance`,
  `synthetics`, `journeys`, `security`, `services`, `github`, `release`, `tests`).
- The shape of the workspaces file and service catalog that the workspace code reads and writes.
- The shapes of test results, summaries, flaky tests and trend data that the pillars and reports pass around.
- The validation error and result shapes, and the token set shape auth code returns.

## Never does

- Never imports any other module; it is the bottom of the import graph.
- Never reads or writes a file; loading and checking manifests is `src/shared/manifest`, environments are
  `src/shared/environment`, workspaces are `src/shared/environment-manager`.
- Never holds values or functions, only `type` and `interface` declarations.

## Entry points

- `src/shared/types/index.ts`: `Environment`, the target name nearly every pillar and command takes.
- `src/shared/types/index.ts`: `EnvironmentConfig`, the config `src/shared/environment` loads.
- `src/shared/types/index.ts`: `RawManifest`, `RepoKind`, the parsed repo manifest.
- `src/shared/types/index.ts`: `WorkspacesFile`, `WorkspaceConfig`, `ServiceCatalog`, the workspace state.
- `src/shared/types/index.ts`: `ResolvedService`, a service resolved for the current workspace.
- `src/shared/types/index.ts`: `Pillar`, `TestResult`, `ValidationError`, test and validation shapes.
