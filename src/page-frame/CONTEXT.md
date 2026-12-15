# Page frame

The frame every Den page sits in: the shell (`shell.js`: the side rail, the bell, the message lookup, the page's fetch and form watches), the header and its workspace pill and health, the top bar with its command search, and the panel. It mounts the other domains' pages, so it sits at the top of the map, beside Start-up. It may use any domain but Doctor.

## Decisions

- The browser files live in `ui/` and are served at `/page-frame/ui/<file>`, through the domain route from #2053. No shims stay in `public/`. Pages load the shell with `<script src="/page-frame/ui/shell.js">`, and they import the header by its URL.
- `header.js` had its own route in the server's start-up file, serving it from `public/`. That route is gone, because the domain route serves it.
- `UI_MODULES` lists only files served from `public/`, so the four frame files aren't in it.
- The index exports nothing yet: the frame has no server code of its own. Its routes and the shell's server parts join it when the server's start-up file is split.
- The map's appendix gives two follow-ups that aren't moves: `rankCommands` and `sudoRun` leave `topbar.js` for the page kit, and the panel widget leaves `panel.js` for the page kit. Until then the kit's error page and combobox import `topbar.js`, and the graph imports `panel.js`.

## Gotchas

- The English message catalog is `i18n/en.js` under `public/`, beside `es.js` and `ja.js`; every page loads it before `shell.js`. New strings go there. Many tests read `shell.js` as text. A test that reads a frame file relative to `public/` names it `../../../page-frame/ui/<file>`, the same key `browserEntries` gives it.
- Changing `shell.js` runs every browser spec: the affected map's shell rule names `src/page-frame/ui/shell.js`. A page's import of the shell doesn't count as an import, so a page change doesn't run the whole suite.
- A browser test with its own fake server must answer `/page-frame/ui/…` (`domainUiFile(url.pathname, PUBLIC)`), or the shell never loads.
