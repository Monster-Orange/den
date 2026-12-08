# arch-ratchet

One lint for file size, function size, import cycles, domain boundaries and duplication. Every number is
baselined at today's level, so nothing goes red on day one, and each can only go down.

```
node tools/arch-ratchet.mjs --report [--top N] [--json]   # today's numbers
node tools/arch-ratchet.mjs --baseline                     # write .arch-baseline.json (its own PR)
node tools/arch-ratchet.mjs --check --base origin/main     # CI: fail if any number got worse
```

It needs typescript (found the same way as strip-comments: the repo's own, or `STRIP_TS=<package.json>`).
Without it, only file sizes are checked.

## What it checks

- **File size:** non-blank lines. Soft 400 (a warning), hard 800. A file over 800 today may not grow; a new
  file may not pass 800. Python, Rust, Go, CSS, Svelte and Vue files count too.
- **Function size:** body lines of each function, method or arrow in TS/JS. Soft 60, hard 120. Per file, the
  count of functions over 120 can't rise, and the largest can't grow.
- **Import cycles:** files in import cycles (relative imports; a test file counts once production code imports it). No file may join a cycle it wasn't in at the base.
- **Domains:** with `domains` set in `.arch-ratchet.json`, a domain reaches another only through that
  domain's `index`, and `shared` never imports a domain. Break counts per domain pair can't rise, and a new
  domain cycle fails. A cycle whose domains all sit inside one base cycle isn't new: a cycle may shrink or
  split, but not grow or join domains from different base cycles.
- **Duplication:** the share of code tokens inside a run of 60+ tokens that appears twice or more (tests
  left out; import and re-export statements left out). The percentage can't rise. `--report` lists the
  most-duplicated file pairs.
- **Moved code (with `--base`):** a new file whose lines are at least 90% lines the same diff removes from
  counted files is moved code. It keeps its source's numbers instead of the new-file caps: the source's line
  cap, function caps and cycle membership. The source and its pieces together can't pass the source's base
  numbers: lines over the hard cap, and functions over the hard cap. A line that several removed files held
  counts toward the removed file that shares the most lines with the new one, and that file is its main
  source when it holds most of the piece's moved lines, so common lines elsewhere in a large diff don't blur where a piece came from. Pieces with the same
  main source may import each other,
  and a run whose copies sit in different pieces isn't new duplication (a run repeated inside one file still
  is). Import lines don't count toward the 90%, and a line still matches when only its relative paths
  (`"./x"` becoming `"../ui/x"`) or a leading `export` changed. A moved file and its functions may grow by
  the lines that hold a relative path, since a longer path can make the formatter wrap them. Copied code (nothing removed), new code beside a shrinking
  file, and a moved file that grows past its source still fail. A rename is moved code too. The change must
  also add each moved file over the soft limits to its own `.arch-baseline.json` (run `--baseline`), with its
  current line count, so the next change is held to it. Leaving import lines out of duplication changes the
  percentage either way: rebuild the baseline when you copy this version in.

- **External folders:** `"external": ["vendor/pack/**"]` names code kept byte for byte from elsewhere. An import
  into it counts like one into node_modules: the file isn't measured and the import isn't a boundary break. Each
  glob is a folder named in full, then `/**`. It is read from the merge-base like the rest of the config, so a
  change can't make its own files external. With `--base`, `--check` also fails when:
  - the change adds an external glob that matches a file counted at the merge-base;
  - a changed external folder, including one the change makes external, doesn't match its `SHA256SUMS` (`<sha256>  <file>` lines): a file not listed, a
    hash that differs, or a listed file that's gone. Each changed file prints as `external changed: <path>`;
  - and always: a file in an external folder imports code outside the external folders (no bridge past a boundary).
  Moving a counted file into an external folder still fails. `exclude` is different: an excluded file that counted
  code imports is still measured.
- **Hiding a file:** a file outside `include`, inside `exclude`, or at a test path, is still measured once counted code imports it. With `--base`, a rename that takes a counted file out of the count fails.
- **Aliases:** a non-relative import resolves through the nearest `tsconfig.json` above the importing file, as tsc does. That means its `compilerOptions.paths` and `baseUrl`, following `extends` chains (later entries in an `extends` list win). An exact key wins; otherwise the `*` pattern with the longest prefix, with each of its targets tried in order. Without `baseUrl`, `paths` are relative to the config that sets them. An alias that lands in `node_modules`, outside the repo, or on a file that isn't tracked doesn't count. The `tsconfig` key pins one config for every file.
- **What it can't see:** imports built at run time (`import(name)` with a variable, `require(name)`), package names, and aliases that don't resolve to a tracked file in the repo (or that no `tsconfig.json` defines).

## Config: `.arch-ratchet.json` (optional)

```json
{
  "include": ["src/**"],
  "exclude": ["scripts/one-off/**"],
  "data": ["src/ui/server/public/i18n/*.js"],
  "sizes": { "fileSoft": 400, "fileHard": 800, "fnSoft": 60, "fnHard": 120 },
  "dup": { "minTokens": 60 },
  "domains": { "Agents": { "paths": ["src/agents/**"], "index": "src/agents/index.ts" } },
  "shared": ["src/shared/**"],
  "tsconfig": "web/tsconfig.json"
}
```

`tsconfig` is optional. Without it, each file uses the nearest `tsconfig.json` above it.

`data` lists files that are data, not code (translations, generated tables). They are never measured, even when imported, so keep the list to exact paths.

With `--base`, the config and the baseline come from the merge-base, so a branch can't loosen its own
check. A config or baseline change lands first, in its own PR, and a baseline only moves down.
