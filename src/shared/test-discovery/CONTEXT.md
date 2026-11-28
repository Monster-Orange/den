# Test discovery

Finding the test modules a person can pick for each pillar, from registered repos' manifests and from test
folders on disk, for the CLI prompts and the web server's module lists.

## Words

- **`TestModule`**: one pickable module: name, display name, description, icon, path, test count, tags.
- **`ModuleManifest`**: a module folder's optional `manifest.yml`: name, description, icon, tags, and perf `optionalFields`.
- **`ModuleScanner`**: the scanner; `scanModules(pillar)` returns a pillar's modules.
- **`Pillar`**: which kind of test is asked for; each has its own source of modules.
- **suites**: modules a repo declares under `tests:` in its manifest, named `<repo>/<name>`.
- **smoke services**: a registered repo's `smoke:` entries, named `<repo>/<service>`.
- **`optionalFields`**: launch-time options a performance module declares, rendered by the web UI.

## Owns

- The mapping from pillar to source: journeys, security, smoke, performance, synthetic and suites each have their own scan; other pillars scan the engine's API tests folder.
- Counting test files by the shared test file extensions, skipping folders that start with `_` and the shared skip list.
- Reading each module folder's `manifest.yml` and falling back to a default description and icon.
- Discovery anchored to the distribution root, never the working directory.

## Never does

- Never imports `src/ui`.
- Never writes a file: it only reads folders and manifests.
- Never runs a test.
- Never finds repos itself: it calls `discoverRepos` from `src/pillars/smoke/discover.ts`,
  `discoverJourneySpecs` from `src/pillars/journeys/discover.ts`, `discoverSecurityTargets` from
  `src/pillars/security/discover.ts` and `listReposWithManifests` from `src/shared/manifest/workspace-manifests.ts`.

## Entry points

- `src/shared/test-discovery/module-scanner.ts`: `moduleScanner`, the shared scanner the CLI and server call `scanModules` on.
- `src/shared/test-discovery/module-scanner.ts`: `ModuleScanner`, the scanner class.
- `src/shared/test-discovery/module-scanner.ts`: `TestModule`, the shape of a listed module.
