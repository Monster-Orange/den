# Projects

Projects and their services: the workspace list, the service catalog, bringing services up and down, their health, and the graph derived from each repo.

## Decisions

- Projects own workspaces. A project is a workspace in the code (`workspaces.ts`). The person never sees the word "workspace".
- The index is the domain's face for other domains: workspaces, the catalog, health, the workspace's organization, the scope, the environment selector, reading and placing a manifest, and the workspace, repo and service-URL names. The service runner, the up plan and the graph derivation are not in it. Their callers import them directly, so a reader of the workspace list never pulls in process code.

## Gotchas

- A test that mocks one of these modules must mock its `src/projects/` path.
- The workspace manager writes state with plain writes, for a reason given in `scripts/state-writes-allow.json`. That list is keyed by path, so a move has to rename its key.
- The scripts in `src/scripts/` that set up projects stay there: the Makefile runs them by path. `src/shared/org-names.js` stays too: the public-name guard and the git hooks load it with plain node.
- The project pages' scripts (`graph.js`, `add-service.js`, `svc-panel.js` and the pickers) stay in `src/ui/server/public/`: the server serves page scripts from that folder only.

## Managed files

- Den keeps one copy of `close-on-merge.yml` and `pr-issue-ref.yml` in `managed-files/files/`, and opens a pull request into each project repo that lacks them or has an old copy. A test holds Den's own `.github/workflows/close-on-merge.yml` identical to the packaged copy: edit the packaged one, then copy it out.
- The PR goes to the repo's `next/queue` when it has one (the train carries it to the default branch, so the default branch alone being off is `pending-train`, no PR), else to the default branch. One PR per repo, none while a `den/managed-files-*` PR is open, never a direct push, signed commit from a throwaway worktree of the repo's clone.
- The first run on an install only records the repos; the backfill (`repo managed backfill`) is the person's run. After that, a repo joining or a changed copy opens PRs. The daily check is read-only plus the bell.
- Every GitHub call goes through the watcher's pause (`mayCall`/`noteAnswer`).
