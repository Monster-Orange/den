# GitHub watch

One shared watcher, in the web server, that watches pull requests' checks and workflow runs for every agent on the install, and tells each agent once when its watch finishes. It paces itself by GitHub's rate-limit headers so agents never spend the account's budget polling.

## Words

- **watch**: one agent's ask to follow a pull request's checks at a head, or one workflow run (`WatchAsk`, seen as `WatchView`).
- **head**: the commit a pull request had when its watch started; a later push needs a new watch.
- **tick**: one round of the loop, asking GitHub at most once per repo (`tick`).
- **interval**: the wait between ticks, doubled while nothing changes, up to the max, and back to the start on a change.
- **budget floor**: `api_budget_floor`; under it the watcher asks nothing until GitHub's reset and refuses new watches.
- **pause**: a stop on asking, for the budget, a `Retry-After` or a secondary rate limit, with why and until when.
- **cap**: how many watches run at once, `watches_max` at least, raised by the calls left; past it a watch is queued.
- **stale watch**: one with no progress for `watch_stale_minutes`, ended with a reason so its slot frees.
- **delivery**: the one message a finished watch sends its agent, with passed, failed and skipped counts and each failure's name and URL.
- **watch status**: `WatchStatus`, the calls left, the reset, the active and queued watches and the interval, written each round.
- **gh response**: `GhResponse`, a REST answer's status, lower-case headers and body, parsed from `gh api -i`.

## Owns

- The watch loop, its pacing, the cap and queue, and ending stale, closed, merged or superseded watches (`GithubWatcher`).
- `<state>/github/watches.json`, the watches kept across a restart, written 0600.
- `<state>/github/watch-status.json`, the status `doctor` and `github status` read.
- The `github:` settings in user.yml, their limits and defaults (`GITHUB_WATCH_LIMITS`, `githubWatchSettings`).
- Turning `gh api -i` output into a response (`parseGhInclude`).

## Never does

- Never runs `gh` or reads a token itself: the server passes a runner into `ghGet`, and tests pass a fake `GhGet`.
- Never types into an agent's session directly: it hands a `Delivery` to the `relay` the server gives it.
- Never imports `src/ui`; the routes and the service live in `src/ui/server/github-watch-routes.ts` and `src/ui/server/github-watch-service.ts`.

## Entry points

- `src/shared/github-watch/watcher.ts`: `GithubWatcher`, `create`, `list`, `cancel`, `tick`, `deliver` and `status` for the server's service.
- `src/shared/github-watch/settings.ts`: `githubWatchSettings`, the checked `github:` settings from user.yml.
- `src/shared/github-watch/settings.ts`: `GITHUB_WATCH_LIMITS`, each setting's range, for the Settings rows.
- `src/shared/github-watch/gh-http.ts`: `ghGet`, a `GhGet` over a `gh` runner.
- `src/shared/github-watch/status-line.ts`: `watchStatusFile`, `readWatchStatus`, where the status is and the last one written.
- `src/shared/github-watch/status-line.ts`: `githubWatchLine`, the one status line for `doctor` and the CLI.
