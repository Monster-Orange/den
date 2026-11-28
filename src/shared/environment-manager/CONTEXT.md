# Environment manager

Den's local-dev core: which repos and services each workspace has, where their checkouts live, how they
depend on each other, and how Den starts, stops, health-checks and tails them on this machine.

## Words

- **workspace**: a named set of repos and services in `config/local/workspaces.yml`; several can be `active`, one is the `focus`.
- **focus**: the default workspace a command targets; **scope** is only a view filter (`all` or one active workspace).
- **service address**: `repo` for a single-service repo, or `repo/subsystem` such as `shop/api`, split by `parseAddress`.
- **catalog**: `config/local/service-catalog.yml`, every repo Den knows, with its `gh` slug or git `remote`.
- **dev-managed**: a repo at the developer's own checkout; Den runs its commands there but never modifies it.
- **managed**: a repo Den clones and keeps on a branch under `.den-services/<repo>/`, or under `den-workspaces/<ws>/<repo>/`.
- **blueprint**: the repo set in `config/den.yml` `defaults.workspace` (or `defaults.workspaces`) that seeds a fresh workspace.
- **work org**: the org a workspace belongs to, resolved by `workspace-org.ts`; managed clone URLs use it.
- **daemon**: a service process Den started, kept in its registry `daemons.json`, with the workspaces that hold it.
- **derived graph**: service dependencies worked out from repo files (SDK imports, service URLs, IaC refs, event rules, readiness handlers), not from hand-written `depends_on`.
- **edge** (in the graph): a dependency `from` to `to`, `hard` (must be up first) or `soft`; the `config/den.yml` `edges:` override is final.
- **alias**: another spelling of a repo name in code or config, collapsed through `graph.aliases`.
- **restore on boot**: bringing back services that were up before the machine or Den restarted.

## Owns

- `config/local/workspaces.yml`: reading, writing, creating, renaming, activating and focusing workspaces.
- `config/local/service-catalog.yml`: the repo catalog and its clone sources.
- The daemon registry `daemons.json` in the state folder, and the last restore result `services-restore.json`.
- Git work on managed clones: clone, branch tracking, setup, delete; a clone guard refuses any destination
  outside Den's own folders or inside a checkout of the same repo.
- The derived dependency graph, its cache `config/local/.graph-cache.json`, and dependency-first up and down order.
- Running a service's commands (up, down, restart, any named command) with streamed output, and readiness
  waits for `depends_on: { wait: true }`.
- HTTP, shell and container health checks, shared by the web server and the CLI.
- Live log tailing: the manifest's `logs.local` command, then the running container, then Den's own log.
- The local secrets readiness check against a repo's committed `.stack-secrets.example.yml`.

## Never does

- Never changes a dev-managed checkout: no clone, no branch switch, no sync (sync runs on managed clones only).
- Never parses manifests itself; it reads them through `src/shared/manifest`.
- Never runs Compose stacks itself; it asks `src/shared/stacks` for compose commands, status and health.
- Never resolves secret values itself; service `secret_env` goes through `src/shared/secrets`.
- Never imports `src/ui`.

## Entry points

- `src/shared/environment-manager/workspaces.ts`: `readWorkspacesFile`, `writeWorkspacesFile`, `getActiveWorkspaces`, `getFocusedWorkspaceName`, workspace state.
- `src/shared/environment-manager/workspaces.ts`: `listWorkspaceServices`, `parseAddress`, `createWorkspace`, list and address a workspace's services.
- `src/shared/environment-manager/catalog.ts`: `readCatalog`, `upsertCatalogEntry`, the repo catalog.
- `src/shared/environment-manager/service-runner.ts`: `resolveService`, `runServiceCommand`, `listDaemons`, run services and read the daemon registry.
- `src/shared/environment-manager/health.ts`: `checkServiceHealth`, `timedOut`, a service's health result.
- `src/shared/environment-manager/derivation/derive-graph.ts`: `deriveGraph`, `resolveRepoPath`, the derived dependency graph.
- `src/shared/environment-manager/derivation/derived-up.ts`: `orderForUp`, `orderForDown`, start and stop order.
- `src/shared/environment-manager/workspace-manager.ts`: `ensureManagedServiceClone`, make or update a managed clone.
