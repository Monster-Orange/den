# Theme contract

The theme contract, `den.theme/v1`, is a look and feel for the web UI, published in a git repo as `den-theme.json`. This domain defines that manifest and checks a theme folder against it.

## Words

- **theme manifest**: `ThemeManifest`, the parsed `den-theme.json`: id, name, version, license, type, shape, mark, favicon, fonts and the colours for each mode.
- **mode**: `ThemeMode`, `dark` or `light`; each mode sets every colour token.
- **colour token**: `ColorToken`, a named colour Den draws with (`bg`, `surface`, `text`, `accent`, `ok`, `warn`, `bad` and the rest).
- **optional colour token**: `OptionalColorToken` (`info`, `violet`), which a theme may leave to the kit's defaults.
- **ground**: a token Den draws text on (`GROUNDS`: `bg`, `surface`, `raised`, `sunken`).
- **contrast rule**: a foreground, a ground and a minimum ratio (`CONTRAST_RULES`): 4.5:1 for text tokens, 3:1 for non-text UI tokens.
- **mark**: the theme's logo, as an `svg`, `png` or `webp` file (each with an optional `_dark` variant), or text.
- **den range**: the manifest's `den` semver range, the Den versions the theme supports (`denRangeIssue`).
- **theme validation**: `ThemeValidation`, the result of `validateThemeDir`: ok, issues and contrast failures.

## Owns

- The `den.theme/v1` id and the `den-theme.json` file name (`THEME_SCHEMA_ID`, `THEME_FILE`).
- The checks `theme validate` and `theme add` run: the JSON Schema, contrast in both modes, the files the manifest names, and the id against the folder.
- The safety rules for an SVG mark (`unsafeSvg`: no script, handlers, foreign HTML, entities or outside references).
- Size limits for raster marks and favicons (`IMAGE_MAX_BYTES`, `RASTER_MIN_PX`).
- Picking a mode's mark file (`markImage`) and listing every file a theme references (`themeFiles`).

## Never does

- Never writes a file; it only reads and checks a theme folder.
- Never vendors or picks a theme: `src/shared/plugins/store.ts` vendors and pins it, and `src/ui/server/theme-runtime.ts` picks the active one and serves it as CSS.
- Never imports `src/ui`.

## Entry points

- `src/shared/theme/contract.ts`: `validateThemeDir`, checks a theme folder, used by the CLI, plugins and the sketch-theme build script.
- `src/shared/theme/contract.ts`: `THEME_FILE`, the manifest's file name.
- `src/shared/theme/contract.ts`: `ThemeManifest`, `ThemeMode`, `ColorToken`, the manifest's types.
- `src/shared/theme/contract.ts`: `themeFiles`, every file the manifest names.
- `src/shared/theme/contract.ts`: `markImage`, `OPTIONAL_COLOR_TOKENS`, what the web server draws per mode.
- `src/shared/theme/contract.ts`: `schemaIssues`, `denRangeIssue`, the schema and version checks plugin manifests reuse.
