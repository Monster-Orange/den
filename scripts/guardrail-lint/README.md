# Guardrail lint

MO's shared lint rules. Each one turns an anti-pattern an agent was caught making into a check that every repo runs on every change. The plan is "Lint as guardrail" in Hub (Den project).

## Run

```
node lint/mo-gates.mjs --base origin/main   # only the lines this branch adds (what a pull request gets)
node lint/mo-gates.mjs --all                # every tracked file: a repo's count
node lint/mo-gates.mjs --pr-text            # PR_TITLE and PR_BODY
node lint/selftest.mjs                      # every rule against its fixtures
```

Exit 0 is clean, 1 is a hit and 2 is an error (a missing base is never a pass). In a repo on the shared workflow, the pull request job runs it through `.github/actions/guardrail-lint`.

## Adopt it in a repo

A private Monster-Orange repo calls the reusable workflow. Add this to a workflow that runs on `pull_request` (and `merge_group`, if the repo has a merge queue):

```yaml
jobs:
  guardrail-lint:
    uses: Monster-Orange/mo-commons/.github/workflows/guardrail-lint.yml@<commit>  # pin a 40-hex mo-commons commit: @main runs whatever rules main has today
    # with:
    #   pr-text: false   # when the repo already judges the PR's title and body
```

Trigger it on `pull_request`, never `pull_request_target`. A repo with a merge queue also triggers on `merge_group`, or the required check never reports in the queue.

It judges only the lines the change adds since its merge base, so hits already on the base never block. Make `guardrail-lint / guardrail-lint` a required check, or have the repo's own required check need it.

**In a public repo.** GitHub lets only private repos call a private repo's workflow. A public repo keeps a copy of `mo-gates.mjs`, `rules.json` and `rules/` (unchanged), and a `SOURCE` file holding the commit here it was copied from. It runs `node <copy>/mo-gates.mjs --base <base sha>` in its pull request job, from the base's copy, so a change can't edit the rules that judge it. `lint.yml` here checks Den's copy on its integration branch (next/queue) each night and on every push to main (`node lint/copy-check.mjs <copy>`): it fails when a copied file differs from that commit, or when the lint has changed since. Then copy the files again and update `SOURCE`.

## Rules

`rules.json` holds them. A `line` rule is a pattern judged line by line, a `module` rule is a file in `rules/` whose `check(src, path)` returns line ranges, and a `pr-text` rule judges the PR's title and body.

A moved file is paired with its old path (`-M30% -C30%`), also when a re-export stays at the old path (git reports it as a copy from a changed file). Every rule then judges only the lines the move changed, never the ones it carried, and a ratchet counts the moved file against its old path's count. Each base file counts once: when a copy takes it, the old path's own row starts from 0. So a pure move counts zero, and a copy can't pay twice. A file moved in from a path the rule doesn't judge counts from 0.

A block moved, between files or within one, is carried too, however little of either file it is (git pairs files only when they are 30% alike). The runner pairs each run of 3 or more lines a change adds with the same lines it removes elsewhere, compared without their indentation, like `git diff --color-moved`. A block needs at least 20 letters or digits, so a run of braces never pairs. Each removed line pairs once, and a copy's old file keeps its lines, so a block that is copied rather than moved is new. A line added inside a moved block splits it, and is judged as new. To stay fast on files of repeated lines, each added line tries at most 32 unused removed lines as a block's start. The cap can only miss a pairing, which judges more lines as new, never fewer. Every rule judges only the lines that aren't carried. A ratchet already counts a moved block once, because it sums the count over every file the change touched.

A `size` rule has no module: it compares each touched file's size in bytes at the base and at HEAD. A file over its `max_bytes` at HEAD is a hit when the change adds it or makes it bigger, so one that shrinks, stays the same or only moves passes. With `--all` it lists every file over the cap. A file the repo lists under `generated` (see below) is exempt.

A `ratchet` rule is a file in `rules/` whose `count(src, path)` lists the lines it counts. With `--base`, the runner sums them over every file the change touched, at the base and at HEAD, and fails when the sum rises. The count is per change, so a block moved from one touched file to another passes, and so does a rename. A new file counts from 0 (so a block moved into a new file still passes), a deleted file's count comes off, and a file with a side that can't be read (binary, over 2 MB) is left out. The base side is the newer of the merge base and `since`. A ratchet marked `opt_in` runs only in a repo whose `.guardrail-lint.json` lists it in `on`. `--all` never judges a ratchet.

| Rule | Catches |
|---|---|
| mo/expect-poll-in-jest | `expect.poll` in a jest file: jest has none |
| mo/no-networkidle | Playwright's `networkidle` wait |
| mo/fixed-date-real-clock | a test case that plants a fixed date and reads the real clock |
| mo/no-fixed-sleep | `waitForTimeout`, or a fixed sleep of 100 ms or more, in a browser test or live check (the scan is Den's brittle-ratchet's, in `rules/brittle-scan.mjs`: keep the two in step) |
| mo/no-positional-locator | `.nth()`, `.first()`, `.last()`, `:nth-child` and friends, or a list read by index, in a browser test or live check |
| mo/no-class-selector | a styling `.class` in a selector string (locator, `$`, waitForSelector, querySelector…) |
| mo/wall-clock-bound | a test that bounds real elapsed time under 1 s (`expect(Date.now() - t0).toBeLessThan(100)`, or through a name) |
| mo/no-source-grep-test | a test that reads a source file's text (`readFileSync`, `readFile`, `Bun.file` on a `.ts`, `.js`, `.css`, `.html`… path, a path under `src/`, or the test's own file) or greps the source (`grep`, `rg`, `git grep`) to check it. Path names are followed through `const` declarations and, inside the loop, `for … of` over source paths. Reading data (JSON, Markdown, YAML), a fixture, a file the test wrote or made in a temp folder, a grep of such a file or of piped-in `input`, or a source file served to a page or run in a VM is fine. So is a read whose text only ever goes into a page: every use of the name holding it sits inside `<style>${…}</style>`, a `setContent`, `addStyleTag`, `addScriptTag` or `addInitScript` call, an `evaluate` call on a page, frame or locator (a one- or two-letter name, or one ending in Page, Frame or Locator), or another such name. A read made directly inside one of those calls is fine too |
| mo/no-assertion-free-test | a test case (`it`, `test`, `.only`, `.each`) with no `expect`, `assert`, `sinon.assert`, `chai.expect`, `t.<assertion>`, `.should` or `throw` in it (a local function it defines but never calls doesn't count), and no call to a helper that has one. A helper counts when it's defined in the file or imported from a test helper path (`helpers/`, `tests/`, `support`, `fixtures`…), or by a relative path that lands in one (`./flow.ts` beside a test in `e2e/`). A table-driven test counts when it calls a table entry in a file that asserts. `.skip`, `.todo`, `{ skip: … }` and `{ skip }` cases are left alone, and so is a file whose `beforeEach` or `afterEach` asserts (an `expect.hasAssertions()` too). A known gap: in a test folder, every sibling import counts as asserting, page objects included, so a spec that only runs `await login(page)` passes |
| mo/no-history-comment | a code comment that records history: an issue or PR number, a person with a date, or "was X before" / "no longer" (history goes in the commit and the PR) |
| mo/comment-count | (ratchet, opt-in) the count of comment lines across the files a change touched, new ones included, rises. Shebangs, license headers and tool directives (eslint, `@ts-`, prettier, coverage, mo/use-effect's `effect:` waiver) don't count; a `mo-lint-ok` line counts, and nothing excuses this rule |
| mo/use-effect | (ratchet) the count of `useEffect`, `useLayoutEffect` and `useInsertionEffect` calls across the files a change touched rises, or a counted effect is new or changed even though the count held (a swap, or waiving an old effect, never frees a slot). Calls are found by every local name: `import { useEffect as ue }`, `const { useEffect: ue } = React`, `React.useEffect`, `R["useEffect"]`. An effect doesn't count when the line directly above it is `// effect: <outside system>` and the waiver names an outside system from the allow list (a subscription, the DOM, the window or document, a timer, an event listener, an observer, storage, a socket, focus, scroll or resize). A waiver that also names fetching, a request, the server or backend, an API, a query, loading, data, props or state doesn't count, and neither does an effect whose body fetches or waits on a promise (`fetch(`, axios, `ky.get`, `client.get`, a query client, `.json()`, `.then(`, `await`, an async callback). Server state uses TanStack Query; a value from props or state is computed during render. Known gap: an effect inside a repo's own wrapper hook (a `useMount` already at the base) is counted only where the wrapper is defined, not at each new caller; and a fetch inside a helper the effect calls without waiting (`refresh(id)`, `setInterval(refresh)`) isn't seen, since the rule doesn't follow calls |
| mo/file-size-cap | (size) a source file over 100 KB (102,400 bytes) that the change adds or makes bigger, except files the repo lists as `generated`, and growth that only changes the quoted paths of import and export lines (a moved file's importers) |

## React repos: TanStack Query

`mo/use-effect` holds the count of effects down. In a React repo, also add TanStack Query's own rules to its ESLint config:

```
npm i -D @tanstack/eslint-plugin-query
```

```js
import pluginQuery from "@tanstack/eslint-plugin-query";
export default [...pluginQuery.configs["flat/recommended"] /* , the repo's own config */];
```

## Where a repo's rules start

A repo's `.guardrail-lint.json`, at its root, may set `since`, the commit where the rules landed there:

```json
{ "since": "<40-hex commit>", "on": ["mo/comment-count"] }
```

`on` turns on the opt-in rules it lists. `exclude` is a list of globs that every rule skips, for code a repo vendors from elsewhere and must keep byte for byte:

```json
{ "exclude": ["skill-packs/pstack/**"] }
```

`generated` lists the generated files the size cap leaves alone (a settings table, a translation table built by a script). The globs follow the same rules as `exclude`, and like it are read from the base's tree, so list a new generated file in a change of its own first:

```json
{ "generated": ["src/gen/**", "src/ui/server/public/settings-registry.js"] }
```

Name each vendored folder, not a parent of the repo's own files. Each glob must start with a folder named in full: `**`, `*.ts` or `**/vendor/**` is refused. Like `since`, `exclude` is read from the base's tree with `--base`, so a change can't exclude its own files: land the exclude first, in its own reviewed change. `--all` reads it from HEAD.

With `--base`, lines already there at that commit never count, even when the base is older. That covers a queue or release branch judged against main, which would otherwise count every line merged before the rules existed. A hit added after `since` still fails. `since` is read from the base's tree, so a change can't set the line that judges it: put it on the base branch first (for a queue judged against main, on main). A branch whose history doesn't include `since` is judged from its merge base as usual. The file is the repo's own, so a public repo's copy of the lint stays unchanged, and its name carries no org's name.

## Excusing a hit

Write `mo-lint-ok: <reason>` on the line or the line above. For a module rule, put it anywhere in the reported range. A tag with no reason does not count. Excuses are counted each week.

## Adding a rule

1. Add it to `rules.json`, with a message that says what is wrong and what to do instead.
2. Add `fixtures/<rule>/red*` (it must fail) and `green*` (it must pass). The selftest fails a rule that has no red fixture.
3. Run it on the real commit where the anti-pattern was caught, and paste the red output in the pull request. Then paste the green output on the fix.
