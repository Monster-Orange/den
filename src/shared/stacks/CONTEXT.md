# Stacks

Runs a repo's Docker Compose project behind the edge, as a "stack": it plans project and container names,
brings stacks up and down, records who holds each one, and reports their status and health.

## Words

- **stack**: one repo's Docker Compose project, run behind the edge with no host ports; its shape is `StackConfig`.
- **`StackConfig`**: a stack's repo, compose `files`, `routes`, `generate`d secrets, `uses`, `env` and `secret_env`.
- **`StackContext`**: the edge config, the stacks and the namespace suffix one command works under.
- **stack namespace**: the suffix a stack's Compose project runs under (`<stack>-<namespace>`); by default the workspace's own name, or its `stack_namespace`.
- **project**: the Compose project name, from `projectName(stack, workspace)`.
- **route**: `<route>` to `<service>:<port>`, served by the edge at a stack hostname.
- **`uses`**: stacks this one needs; they start first and share a private link network.
- **owner**: a workspace that holds a stack's project, recorded with its checkout; down stops the project only when no other live owner remains.
- **`DEN_OWNER_LABEL`**: the container label Den sets so it acts only on containers of its own stack and checkout.
- **compose commands**: the up, down and health commands Den supplies for a repo whose `.den.yml` has a `compose:` section.

## Owns

- Reading stacks from each repo's `.den.yml` `compose:` section and from `stacks:` in `config/den.yml`; a
  manifest stack wins over a config stack of the same name.
- Per-project local state under the edge state folder, `stacks/<project>/`: `generated.env` (random
  secrets, mode 0600), `override.yml` and `owners.json`.
- The stack's edge route file, `dynamic/stack-<project>.yml`, and joining the edge container to routed networks.
- Running `docker compose` and `docker network` for stack up, down, restart, ps, logs and health.
- The owner refcount: claim on up, refuse a different checkout, release on down.
- Compose-stack health judged in-process from one shared `docker ps` listing.
- Read-only status rows for every stack, and clashes where two namespaces claim one project.

## Never does

- Never starts or stops the edge itself; it reads the edge config from `src/shared/edge` and only writes
  its own route files.
- Never decides which workspaces are active or focused; it reads `src/shared/environment-manager/workspaces.ts`.
- Never resolves secret values itself; `secret_env` goes through `src/shared/secrets`.
- Never acts on a container that lacks its own owner label for that stack.
- Never imports `src/ui`; the CLI (`src/ui/cli/stack-command.ts`) and server print what it returns.

## Entry points

- `src/shared/stacks/runtime.ts`: `stackUp`, `stackDown`, `stackRestartService`, `stackLogs`, `stackHealth`, run a stack.
- `src/shared/stacks/status.ts`: `loadStackContext`, `resolveStackWorkspaces`, the context and namespace for a workspace.
- `src/shared/stacks/status.ts`: `stackStatuses`, `runningWorkspaceStacks`, `rejoinRunningStacks`, status rows and edge rejoin.
- `src/shared/stacks/manifest-commands.ts`: `effectiveLocalCommands`, `localCommandsFor`, a service's local commands with compose defaults.
- `src/shared/stacks/compose-health.ts`: `composeHealth`, `containerHealth`, in-process health checks.
- `src/shared/stacks/config.ts`: `readStacks`, every stack for the focused workspace.
- `src/shared/stacks/owners.ts`: `recordStackOwner`, `releaseStackOwner`, the owner refcount.
- `src/shared/stacks/namespace.ts`: `resolveStackNamespace`, `stackNamespaceRows`, where a workspace's suffix comes from.
