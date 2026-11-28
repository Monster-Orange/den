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
  domain cycle fails.
- **Duplication:** the share of code tokens inside a run of 60+ tokens that appears twice or more (tests
  left out). The percentage can't rise. `--report` lists the most-duplicated file pairs.

- **Hiding a file:** a file outside `include`, inside `exclude`, or at a test path, is still measured once counted code imports it. With `--base`, a rename that takes a counted file out of the count fails.
- **What it can't see:** imports built at run time (`import(name)` with a variable, `require(name)`), and paths that aren't relative (package names, aliases).

## Config: `.arch-ratchet.json` (optional)

```json
{
  "include": ["src/**"],
  "exclude": ["scripts/one-off/**"],
  "data": ["src/ui/server/public/i18n/*.js"],
  "sizes": { "fileSoft": 400, "fileHard": 800, "fnSoft": 60, "fnHard": 120 },
  "dup": { "minTokens": 60 },
  "domains": { "Agents": { "paths": ["src/agents/**"], "index": "src/agents/index.ts" } },
  "shared": ["src/shared/**"]
}
```

`data` lists files that are data, not code (translations, generated tables). They are never measured, even when imported, so keep the list to exact paths.

With `--base`, the config and the baseline come from the merge-base, so a branch can't loosen its own
check. A config or baseline change lands first, in its own PR, and a baseline only moves down.
