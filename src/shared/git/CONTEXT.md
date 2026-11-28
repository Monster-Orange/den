# Git lookups

Small git and GitHub lookups other domains need: a checkout's `origin` URL read straight from its git config, and a pull request's state from `gh`.

## Words

- **origin URL**: the `remote.origin.url` of a checkout, the same answer as `git config --get remote.origin.url`.
- **git dir**: the `.git` folder found by walking up from a folder, or the folder a `gitdir:` file points to (`findGitDir`).
- **common dir**: a linked worktree's main git dir, whose config holds the origin.
- **lookup roots**: `GitLookup.roots`, resolved repo roots the lookup must stay inside; anything outside reads as no origin.
- **PR state**: a pull request's `state` and `number`, from `gh pr view --json number,state` (`ghPrState`).
- **ref**: a pull request number, URL or branch; an empty ref means the current branch's pull request.

## Owns

- Reading a checkout's origin URL without spawning `git`, so the web server's request path never blocks on a child process.
- Parsing a git config file's `[remote "origin"]` url (`originUrlFromConfig`).
- Keeping the lookup inside the given roots: the `.git` pointer, git dir, common dir and config must each be inside one.
- Running `gh pr view` with a timeout and a bounded output, rejecting any answer that is not that JSON.

## Never does

- Never writes a file or changes a repo.
- Never reads a GitHub token: `ghPrState` runs `gh` as the person, and only the ref and repo go out.
- Never imports `src/ui`; contained reads come from `src/shared/manifest/contained-read.ts`.

## Entry points

- `src/shared/git/origin-url.ts`: `readOriginUrl`, a folder's origin URL or null, used by manifest resolution.
- `src/shared/git/origin-url.ts`: `GitLookup`, the roots that keep the lookup contained.
- `src/shared/git/gh-pr-state.ts`: `ghPrState`, a PR-state checker for the usage report.
