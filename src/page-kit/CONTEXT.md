# Page kit

What every domain's pages are built from: the dialog, popover, busy state, combobox, value words, the error page and QR code, the tab count, the theme contract, plugins, and the server code that serves the page assets. It sits just above Shared, so any domain's pages may use it. Over time these move into den-ui.

## Decisions

- The browser modules live in `ui/` and are served at `/page-kit/ui/<file>` (the domain route from #2053). Pages import them by that URL. Within `ui/`, files import each other with `./`; a file that stays in `public/` is imported by its served URL (`/x.js`).
- No shims stay in `public/` for these files. Every page, test and HTML file names the new path.
- `UI_MODULES` lists only files served from `public/`. Files in a domain's `ui/` are served by `domainUiFile`, so they are not in that list.
- The index is the kit's face for other domains: the asset serving, plugins and the theme contract. The page frame (`shell.js`, `header.js`, `topbar.js`, `panel.js`) is its own domain at the top of the map, because it mounts other domains' pages.
- The old TypeScript paths (`src/shared/plugins/`, `src/shared/theme/contract.ts`, `src/ui/cli/plugin-command.ts`, `src/ui/server/ui-assets.ts`) are one-line shims left by the move. New code imports from `src/page-kit/`.

## Gotchas

- Jest maps `/x.js` to `public/` and `/<domain>/ui/x.js` to `src/<domain>/ui/`. A test that reads a kit file relative to `public/` names it `../../../page-kit/ui/<file>`, the same key `browserEntries` gives it.
- A browser test with its own fake server must also answer `/page-kit/ui/…` (add `domainUiFile(url.pathname, PUBLIC)` to its handler), or every page that loads the kit hangs.
- The page string catalogs (`public/i18n/es.js`, `ja.js`) belong to the kit too, but they haven't moved yet: about forty tests read them through their own helpers.
