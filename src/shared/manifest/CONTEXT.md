# Manifest

Finds, reads, merges and validates a repo's Den manifest (`.den.yml`, or `.den.json` as a fallback), and
works out from it where each service runs and where a person opens it.

## Words

- **manifest**: a repo's `.den.yml` or `.den.json`, parsed as a `RawManifest` from `src/shared/types`.
- **held manifest**: Den's own copy at `manifests/<repo>.den.yml`, used when a checkout has none; the repo's own file always wins.
- **override**: `manifests/<repo>.override.yml`, deep-merged onto whichever base won; it may only change keys the base has.
- **`ManifestLayer`**: `repo`, `held` or `override`, one source file that went into the loaded manifest.
- **`ManifestLoad`**: the merged manifest with the layers it came from.
- **schema version**: the manifest's version; `CURRENT_SCHEMA_VERSION` is 1, and `migrateManifest` walks older ones up.
- **`Placement`**: where a service runs for the viewed env: `Runs` is `local`, `remote` or `none`, with a `PlacementTarget` for remote.
- **`PlacementTarget`**: a remote service's env, account, health URL and expected status.
- **`depends_on`**: a service's dependencies, a name or `{ service, wait }`; `normalizeDep` gives both forms one shape.
- **`OpenLink`**: a service's open URL for an env: its `urls.<env>`, else the origin of its HTTP health URL.
- **contained read**: `readWithin`, reading a file only when its real path lies inside allowed roots.

## Owns

- The lookup order for a repo's manifest: the repo's own file, then the held one, then the override on top;
  the held folder is `manifests/` under the Den root, or `DEN_MANIFESTS_DIR`.
- The override merge rules: maps merge by key, lists and scalars replace, `null` deletes, unknown keys are errors.
- The zod schemas for each manifest version and the validator that reports errors per layer, naming its file.
- The placement rules, and the refusal text for any command on a remote service.
- Reading a repo's git origin from its git config file, without spawning git.
- The list of every service in the active workspaces with its repo's manifest, focused workspace first.

## Never does

- Never writes a manifest or any other file; it only reads.
- Never starts, stops or execs a service; it only says whether Den may, through `placementRefusal`.
- Never decides which workspaces are active; it asks `src/shared/environment-manager/workspaces.ts` and
  reads the repo list from `src/shared/environment-manager/catalog.ts`.
- Never imports `src/ui`.

## Entry points

- `src/shared/manifest/read-manifest.ts`: `readManifest`, `readManifestAsync`, the merged manifest for a repo path, or null.
- `src/shared/manifest/read-manifest.ts`: `loadManifest`, `repoManifestPath`, the manifest with its layers, and the repo's own file.
- `src/shared/manifest/validate-manifest.ts`: `validateManifest`, `validateManifestLayers`, check a manifest, or each layer of a repo's.
- `src/shared/manifest/placement.ts`: `servicePlacement`, `placementRefusal`, where a service runs and why Den must not act on it.
- `src/shared/manifest/deps.ts`: `depService`, `normalizeDep`, read `depends_on` entries.
- `src/shared/manifest/service-links.ts`: `openUrlFor`, `linksFor`, a service's open URL and links.
- `src/shared/manifest/workspace-manifests.ts`: `listServicesWithManifests`, every active service with its manifest.
- `src/shared/manifest/contained-read.ts`: `readWithin`, `rootRefusal`, read only inside checked folders.
