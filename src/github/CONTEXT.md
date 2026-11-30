# GitHub

Den's calls to GitHub: sign-in by device code, the issue writes agents ask
for, the check watches, and the GitHub lists the pages show.

## Decisions

- One watcher per machine. Every agent shares one GitHub sign-in and its
  hourly API budget, so agents never poll GitHub themselves: they ask
  `GithubWatcher`, which watches at most `github.watches_max` at once and
  refuses new watches while the budget is under `github.api_budget_floor`,
  saying until when.
- Agents may create, comment on, label and set the milestone of an issue.
  Closing, reopening, deleting, transferring, locking and pinning are
  always refused (`ISSUE_WRITE_REFUSED_ACTIONS`); those stay a person's.
- Text an agent files on a public repo, or one whose visibility isn't
  known, is checked for names that stay out of public text
  (`filedTextCheck`). A hit refuses the write and nothing is sent.
- The GitHub App's client id is public by design (device flow has no
  secret). A test points Den at a fake GitHub with `DEN_TEST_GITHUB_URL`.

## Gotchas

- The old paths in `src/shared/` and `src/ui/` are one-line shims while
  importers move. Importers that still use an old path keep a
  `jest.mock` of it working (`tests/unit/cli/web-service.test.ts` mocks
  `src/shared/owner-github.js`). Code that imports the new path is not
  reached by such a mock.
