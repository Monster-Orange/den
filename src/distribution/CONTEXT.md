# Distribution

`den create`: scaffolding a new distribution, a repo that pins Den as a dependency and carries its own name, config and manifests.

## Decisions

- Create writes only into a new or empty folder, and opens every file with `wx`. It never overwrites a file, so a second run can't damage the first.
- Running create again on a folder whose `den.yml` already names this distribution answers ok with `existed: true` and writes nothing (`existingDistribution`).
- The new repo pins the Den version that is running create (`runningDenVersion`, read from the engine's `package.json`), not the latest on npm.
- The web port and address go in a gitignored local file, because they belong to this machine, not the team.

## Gotchas

- `bin/den` starts `src/ui/cli/create-main.ts` (Start-up), which calls `runCreate` here. `src/ui/cli/create.ts` is a one-line shim until a later PR removes it.
- `scripts/state-writes-allow.json` allows this file's two direct writes by path. Moving the file means moving that entry.
