# den-ui (the UI kit)

The UI kit Den is built from, published to npm as `@monster-orange/den-ui`: design tokens, self-hosted fonts,
the global shell and the components more than one product needs. It is framework-free: CSS custom properties,
ES modules and custom elements, with no build step at runtime.

## Words

- **token**: a CSS custom property in `src/tokens.css` (colour in both modes, type, radius, spacing, motion, layers, touch targets), every rule at zero specificity with `:where()`.
- **mode**: light or dark, picked by `data-mode` on `<html>`, else by `prefers-color-scheme`.
- **theme**: a stylesheet laid over the tokens, such as `themes/sketch.css`, built from its `den-theme.json`.
- **shell**: the global frame (top bar, left rail with pins, version chip, What's new, Report, update pill), drawn by `shellHtml` and wired by `hydrateShell`.
- **adapter**: the calls a product hands `DenUI.configure` (`changelog`, `applyUpdate`, `fileReport`, `request`, ...); the kit names no server URL of its own.
- **kit words**: the kit's strings in `en`, `es` and `ja`, looked up with `kitT`; `{product}` is filled from `setProduct`.
- **busy**: the working pop-up and button dots (`busyAction`, `pending`, `holdDots`, `holdRow`, `watchForms`).
- **dialog**: the kit's modal asks (`askConfirm`, `askText`, `tell`) and focus return (`focusBack`, `focusWhenFree`).
- **update pill**: the see-through pill over the top bar that offers Reload when a new version is out (`showUpdate`).
- **nav inventory**: the measured shape of the shell's nav (`collectNav`, `fingerprint`, `compareNav`), with reference shots per browser and width.
- **parity**: the `den-ui-parity` check that fails when a product keeps its own copy of a kit component, unless its `DIVERGE.md` names it.

## Owns

- The package's entry points: every path in `package.json` `exports` (CSS, modules, `marks/*`, `site/*`, `inventory`).
- The design tokens, the Rubik and Space Mono woff2 files, `base.css` and the generated `themes/sketch.css`.
- The shell's markup and its client wiring, pure markup in `shell-html.js` so it renders in Node and in the page.
- The kit's own words in three languages, and the products' added words in memory (`addStrings`).
- Per-viewer UI memory in `localStorage`: the Report form's choices and the rail's folded sections.
- The nav inventory reference files under `inventory/reference/`.
- The `den-ui-parity` command (`bin/den-ui-parity.mjs`).

## Never does

- Never imports Den's own code: its modules import only each other, Node built-ins and the CodeMirror and Lezer packages.
- Never calls a product's server by a URL it chose: server calls go through the adapter, or a URL the caller passes in.
- Never decides which kit files Den serves: `src/ui/server/ui-assets.ts` lists them (`KIT_FILES`) and serves them at `/kit/<file>`.
- Never holds a product's own words: a product adds them with `addStrings`.

## Entry points

- `packages/den-ui/src/kit.js`: default export `DenUI` (`configure`, `hydrate`, `mount`), the one page entry that draws and wires the shell and its parts.
- `packages/den-ui/src/time.js`: `formatTime`, `timeHtml`, `formatTitle`, `currentTimeZone`, date-times for people in their own time zone, in the page or in Node.
- `packages/den-ui/src/shell-html.js`: `shellHtml`, `bellPanelHtml`, the shell's markup as strings, for server or browser render.
- `packages/den-ui/src/shell-client.js`: `hydrateShell`, `hydrateBell`, `hydrateSearch`, binds behaviour to markup `shell-html.js` drew.
- `packages/den-ui/src/dialog.js`: `dialogHtml`, `askConfirm`, `focusWhenFree`, the kit's dialogs.
- `packages/den-ui/src/busy.js`: `busyAction`, `pending`, `OPEN_MS`, the working pop-up and button dots.
- `packages/den-ui/src/report.js`: `openReport`, the Report form.
- `packages/den-ui/inventory/nav-inventory.js` (export `./inventory`): `collectNav`, `compareNav`, `pinNavFonts`, `NAV_BROWSER_IMAGE`, for tests that measure the shell's nav.
