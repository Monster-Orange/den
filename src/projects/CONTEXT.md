# Projects

Projects and their services: the workspace list, the service catalog, bringing services up and down, their health, and the graph derived from each repo.

## Decisions

- Projects own workspaces. A project is a workspace in the code (`workspaces.ts`). The person never sees the word "workspace".
- The index is the domain's face for other domains: workspaces, the catalog, health, the workspace's organization, the scope, the environment selector, reading and placing a manifest, and the workspace, repo and service-URL names. The service runner, the up plan and the graph derivation are not in it. Their callers import them directly, so a reader of the workspace list never pulls in process code.
- The old paths under `src/shared/environment-manager/`, `src/shared/environment/`, `src/shared/manifest/`, `src/shared/stacks/`, `src/shared/skill-packs/`, `src/shared/`, `src/ui/cli/` and `src/ui/server/` are one-line shims left by the move. New code imports from `src/projects/`. The shims go in a later PR, once no open PR imports the old paths.

## Gotchas

- A test that mocks one of these modules must mock its `src/projects/` path. The moved files import each other by their new paths, so a mock of an old shim path never applies to them.
- The workspace manager writes state with plain writes, for a reason given in `scripts/state-writes-allow.json`. That list is keyed by path, so a move has to rename its key.
- The scripts in `src/scripts/` that set up projects stay there: the Makefile runs them by path. `src/shared/org-names.js` stays too: the public-name guard and the git hooks load it with plain node.
- The project pages' scripts (`graph.js`, `add-service.js`, `svc-panel.js` and the pickers) stay in `src/ui/server/public/`: the server serves page scripts from that folder only.
