# Smoke repo access

Finding a repo's GitHub owner and name from its git remote, the commit deployed to an environment, and a
local clone of a repo at that commit, so smoke tests run against what is deployed.

## Words

- **`GitHubCoords`**: a repo's GitHub `owner` and `repo`, parsed from its remote URL.
- **origin**: the URL `git remote get-url origin` gives for a local checkout.
- **`DeployedRef`**: the commit `sha` deployed to an environment, with its branch, time and deployment id.
- **deployment**: a GitHub deployment record; only one whose latest status is `success` counts.
- **clone dir**: `.smoke-clones/<repo>/<environment>/` under the distribution root, a shallow clone at the deployed commit.
- **`.deployed-sha`**: the stamp file in a clone dir naming the commit it is checked out at.
- **managed repos org**: the GitHub org whose repos Den lists to register: the configured `github_org`, else the distribution's own checkout's owner.

## Owns

- The `.smoke-clones/` folder, anchored to the distribution root, never the working directory.
- Each clone's `.deployed-sha` stamp, written atomically; a matching stamp skips the fetch.
- Parsing GitHub HTTPS and SSH remote URLs.
- Walking an environment's deployments newest first to the last successful one.

## Never does

- Never imports `src/ui`.
- Never decides whether a clone destination is safe: it calls `assertSafeCloneDestination` from `src/shared/environment-manager/clone-guard.ts`.
- Never uses the engine's or a parent checkout's remote to pick the org: only a distribution that is the top of its own repo.
- Never treats a placeholder org (as `src/shared/den-config.ts` defines it) as an org.
- Never runs smoke tests: `src/pillars/smoke` does, using these.

## Entry points

- `src/shared/smoke/git-remote.ts`: `getGitHubCoords`, a local repo's owner and name, used by the CLI, setup and local registration.
- `src/shared/smoke/git-remote.ts`: `getGitRemoteOrigin`, `parseGitHubOwnerRepo`, the raw origin URL and its parse.
- `src/shared/smoke/git-remote.ts`: `managedReposOrg`, the org to list repos from, or null.
- `src/shared/smoke/branch-resolver.ts`: `resolveDeployedRef`, the latest successful deployment's commit, through `gh`.
- `src/shared/smoke/repo-cloner.ts`: `ensureRepoAtSha`, a clone at the deployed commit, returning its path.
- `src/shared/smoke/repo-cloner.ts`: `cloneDirFor`, the clone dir for a repo and environment.
