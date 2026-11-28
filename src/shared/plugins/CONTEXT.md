# Plugins

The plugin contract (`den.plugin/v1`) and the store that says where a distribution's plugins live and how
added ones are pinned. A folder that holds only a `den-theme.json` counts as a theme plugin.

## Words

- **plugin**: a folder `plugins/<id>/` in the distribution, described by a `den-plugin.json` or a `den-theme.json`.
- **`PluginManifest`**: the parsed `den-plugin.json`: id, name, version, license, `den` range, maintainer, `provides`, `capabilities`.
- **implicit theme plugin**: a folder with only a `den-theme.json`, read as one plugin that provides a theme.
- **`provides`**: one `PluginProvide` per extension point, each with a `kind` such as `theme`, `page` or `secrets`.
- **`PluginTier`**: `files`, `browser` or `server`; the highest tier among a plugin's kinds (`KIND_TIERS`).
- **capabilities**: what a plugin asks to do; `actingCapabilities` picks out the ones that act (`api.actions:`, `secrets:`, `exec:`, `net:`, `send:`).
- **local plugin**: a `plugins/<id>/` with no lock entry, the distribution's own; being present is its approval.
- **added plugin**: one vendored from a git source and pinned in the lock.
- **`LockEntry`**: an added plugin's pin: source, ref, commit, `sha256` of its files, kinds, approved capabilities, `tracking`.
- **`PluginSource`**: a parsed `<repo>[/<subpath>]@<ref>` spec; the ref is a tag or commit, never "latest".
- **`plugins.allow`**: the `<host>/<owner>` list in the distribution's `den.yml` that limits where plugins come from.
- **`BUILTIN_ID`**: `den`, the id of Den's own theme, which no distribution plugin may use.

## Owns

- The `den-plugin.json` format and its checks in `validatePluginDir`: the schema, each provided kind's own
  check, a named maintainer, a README saying tier and limits (files tier exempt), and an SPDX license.
- The plugin id rule `PLUGIN_ID` and its plain-words form `PLUGIN_ID_RULE`.
- The lock file `plugins.lock.json`: reading it and writing it atomically with entries sorted by id.
- Listing what is under `plugins/`: every folder (reported even without a manifest), symlinks, and the ids
  that provide a theme.
- The content hash of a plugin's files, and the list of files that are not committed in git.
- Parsing plugin source specs and checking them against `plugins.allow`.

## Never does

- Never fetches or vendors a plugin itself; `plugin add` and `theme add` in `src/ui/cli/plugin-command.ts`
  and `src/ui/cli/theme-command.ts` clone, copy and call `writeLock`.
- Never validates a theme's own rules; it calls `validateThemeDir` in `src/shared/theme/contract.ts`.
- Never imports `src/ui`.

## Entry points

- `src/shared/plugins/manifest.ts`: `validatePluginDir`, check a plugin folder and get its `PluginInfo` and issues.
- `src/shared/plugins/manifest.ts`: `themeDirIn`, the folder of the theme a plugin provides, or null.
- `src/shared/plugins/manifest.ts`: `PLUGIN_ID`, `PLUGIN_FILE`, `actingCapabilities`, the id rule, file name and capability filter.
- `src/shared/plugins/store.ts`: `readLock`, `writeLock`, read and write `plugins.lock.json`.
- `src/shared/plugins/store.ts`: `parsePluginSource`, `refKind`, `sourceAllowed`, parse a source, ask git what its ref is, check it is allowed.
- `src/shared/plugins/store.ts`: `pluginDirFor`, `pluginDirNames`, `installedThemeIds`, find plugin folders in a distribution.
- `src/shared/plugins/store.ts`: `pluginContent`, `hashFiles`, the files a plugin consists of and their hash.
