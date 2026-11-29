#!/usr/bin/env node
/* eslint-env node, browser */
/* global DATA */
import { chromium } from "playwright";
import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
if (!args.proto || !args.real) {
  console.error(
    "usage: shell-fidelity.mjs --proto <den-shell.html> --real <url> [--page /services] [--widths 1440,1024] [--brand den|mo] [--mode dark|light] [--theme id] [--shots dir] [--json file] [--proto-fonts 1]",
  );
  process.exit(2);
}
const PAGE = args.page ?? "/services";
const WIDTHS = (args.widths ?? "1440,1024").split(",").map(Number);
const BRAND = args.brand ?? "den";
const MODE = args.mode ?? "dark";
const REAL = args.real.replace(/\/$/, "");

let TOKEN = process.env.DEN_WEB_TOKEN ?? null;
async function postSettings(body) {
  if (!TOKEN) {
    const { execFileSync } = await import("child_process");
    const cmd = [args.cli ?? "den", "web", "token", "--print"];
    const shown = execFileSync(
      "script",
      process.platform === "darwin"
        ? ["-q", "/dev/null", ...cmd]
        : [
            "-qec",
            cmd.map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(" "),
            "/dev/null",
          ],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
    );
    TOKEN = /den_pt_[A-Za-z0-9_-]+/.exec(shown)?.[0] ?? "";
  }
  const r = await fetch(`${REAL}/api/settings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify(body),
  });
  if (!r.ok)
    throw new Error(`shell-fidelity: POST /api/settings answered ${r.status}`);
}

const PROTO_PAGE = {
  "/": "overview",
  "/local-dev": "overview",
  "/graph": "graph",
  "/edge": "edge",
  "/services": "services",
  "/logs": "logs",
  "/tests": "tests",
  "/environments": "envs",
  "/release": "releases",
  "/settings": "settings",
};

const ITEM = PAGE === "/tests" ? "logs" : "tests";

const TYPE = [
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "textTransform",
];
const BOX = [
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "height",
];

const PAIRS = [
  [
    "top bar",
    ".top",
    ".den-top",
    [
      "height",
      "paddingLeft",
      "paddingRight",
      "columnGap",
      "borderBottomWidth",
      "fontSize",
      "lineHeight",
    ],
  ],
  [
    "brand title",
    ".brand",
    ".den-brand > span.den-title",
    ["fontSize", "fontWeight", "letterSpacing", "textTransform"],
  ],
  ["brand gap", ".brand", ".den-brand", ["columnGap"]],
  ["brand mark", ".mark", ".den-mark", ["width", "height"]],
  [
    "scope part (org)",
    '.scope [data-pop="org"]',
    "#org-crumb",
    [...TYPE, ...BOX, "columnGap"],
  ],
  ["scope key (org)", '.scope [data-pop="org"] .k', "#org-crumb .den-k", TYPE],
  [
    "scope part (workspace)",
    '.scope [data-pop="ws"]',
    "#ws-pill",
    [...TYPE, ...BOX, "columnGap", "borderTopLeftRadius"],
  ],
  [
    "scope key (workspace)",
    '.scope [data-pop="ws"] .k',
    "#ws-pill .den-k",
    TYPE,
  ],
  [
    "scope part (hover)",
    '.scope [data-pop="ws"]',
    "#ws-pill",
    ["height", "@bg=--sunken", "@color=--text"],
    { state: "hover" },
  ],
  [
    "scope part (env)",
    '.scope [data-pop="env"]',
    "#env-btn",
    [...TYPE, ...BOX, "columnGap"],
  ],
  ["scope key (env)", '.scope [data-pop="env"] .k', "#env-btn .den-k", TYPE],
  [
    "popover",
    ".pop",
    ".den-pop",
    [
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "borderTopLeftRadius",
      "borderTopWidth",
      "minWidth",
      "fontSize",
      "lineHeight",
      "@bg=--raised",
    ],
    { state: "menu" },
  ],
  ["popover offset", ".pop", ".den-pop", ["@below=6"], { state: "menu" }],
  [
    "menu label",
    ".pop .ml",
    ".den-pop .den-ml",
    [...TYPE, ...BOX],
    { state: "menu" },
  ],
  [
    "menu item",
    ".pop .mi",
    ".den-pop .den-mi",
    [...TYPE, ...BOX, "columnGap", "borderTopLeftRadius", "@color=--text"],
    { state: "menu" },
  ],
  [
    "menu item (checked ✓)",
    '.pop .mi[aria-checked="true"]',
    '.den-pop .den-mi[aria-checked="true"]',
    ["content", "@color=--accent-text"],
    { state: "menu", pseudo: "::after" },
  ],
  [
    "scope separator",
    ".scope .sep",
    ".den-scope .den-sep",
    ["fontSize", "fontWeight"],
  ],
  ["what's new", ".whatsnew", "#version-pill", [...TYPE, ...BOX, "columnGap"]],
  [
    "what's new dot",
    ".whatsnew .badge-dot",
    "#version-pill .v-pip",
    ["width", "height"],
  ],
  [
    "user menu",
    '[data-pop="user"]',
    ".den-top .appearance-btn",
    [...TYPE, ...BOX],
  ],
  [
    "search",
    ".search",
    ".den-search",
    [
      ...TYPE,
      ...BOX,
      "columnGap",
      "maxWidth",
      "flexBasis",
      "flexGrow",
      "borderTopLeftRadius",
      "borderTopWidth",
      "@bg=--sunken",
      "@color=--faint",
    ],
  ],
  [
    "search kbd",
    ".search kbd",
    ".den-search kbd",
    [
      ...TYPE,
      ...BOX,
      "borderTopLeftRadius",
      "borderBottomWidth",
      "@bg=--surface",
      "@color=--muted",
    ],
  ],
  ["chips", ".chips", ".den-chips", ["columnGap"]],
  [
    "status chip",
    '.chip[data-act="status"]',
    "#den-status",
    [
      ...TYPE,
      ...BOX,
      "columnGap",
      "borderTopLeftRadius",
      "borderTopWidth",
      "@bg=--surface",
    ],
  ],
  [
    "status chip dot",
    '.chip[data-act="status"] .dot',
    "#den-status .den-dot",
    ["width", "height", "borderTopLeftRadius"],
  ],
  [
    "runs chip",
    '.chip[data-act="dock"]',
    "#den-runs",
    [...TYPE, ...BOX, "columnGap", "borderTopLeftRadius", "borderTopWidth"],
  ],
  [
    "runs chip dot",
    '.chip[data-act="dock"] .dot',
    "#den-runs .den-dot",
    ["width", "height", "@bg=--faint"],
  ],
  [
    "lock chip",
    '.chip[data-pop="lock"]',
    "#den-lock",
    [...TYPE, ...BOX, "columnGap", "borderTopLeftRadius", "borderTopWidth"],
  ],
  [
    "user menu (open)",
    ".pop",
    ".den-pop",
    [
      "paddingTop",
      "paddingLeft",
      "borderTopLeftRadius",
      "borderTopWidth",
      "minWidth",
      "fontSize",
      "@bg=--raised",
    ],
    { state: "user" },
  ],
  [
    "user menu offset",
    ".pop",
    ".den-pop",
    ["@below=6"],
    { state: "user", anchor: ['[data-pop="user"]', "#appearance-btn"] },
  ],
  [
    "user menu label",
    ".pop .ml",
    ".den-pop .den-ml",
    [...TYPE, ...BOX],
    { state: "user" },
  ],
  [
    "user menu item",
    ".pop .mi",
    ".den-pop .den-mi",
    [...TYPE, ...BOX, "columnGap", "borderTopLeftRadius"],
    { state: "user" },
  ],
  [
    "user menu rule",
    ".pop .hr",
    ".den-pop .den-hr",
    ["height", "marginTop", "marginBottom", "@bg=--border"],
    { state: "user" },
  ],
  [
    "lock form",
    ".pop form",
    ".den-pop form",
    [
      "rowGap",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "width",
    ],
    { state: "lock" },
  ],
  [
    "lock input",
    ".pop input",
    ".den-pop #den-lock-pw",
    [...TYPE, ...BOX, "borderTopLeftRadius", "borderTopWidth", "@bg=--bg"],
    { state: "lock" },
  ],
  [
    "lock button",
    ".pop form .btn",
    ".den-pop form .den-btn",
    [...TYPE, ...BOX, "borderTopLeftRadius"],
    { state: "lock" },
  ],
  [
    "lock note",
    ".pop .note",
    ".den-pop .den-note",
    ["fontSize", "lineHeight", "@color=--muted"],
    { state: "lock" },
  ],
  [
    "drawer",
    ".drawer",
    ".den-drawer",
    ["width", "borderLeftWidth", "@bg=--surface"],
    { state: "drawer" },
  ],
  [
    "drawer head",
    ".drawer .dh",
    ".den-drawer .den-dh",
    [...BOX, "columnGap", "borderBottomWidth"],
    { state: "drawer" },
  ],
  [
    "drawer title",
    ".drawer .dh h2",
    ".den-drawer .den-dh h2",
    TYPE,
    { state: "drawer" },
  ],
  [
    "drawer body",
    ".drawer .db",
    ".den-drawer .den-db",
    ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "rowGap"],
    { state: "drawer" },
  ],
  [
    "drawer section",
    ".drawer h2.sec",
    ".den-drawer .den-sec",
    [...TYPE, "marginBottom", "@color=--muted"],
    { state: "drawer" },
  ],
  [
    "problem card",
    ".prob-card",
    ".den-prob-card",
    [
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "rowGap",
      "borderTopLeftRadius",
      "borderTopWidth",
    ],
    { state: "drawer" },
  ],
  [
    "problem card button",
    ".prob-card .btn",
    ".den-prob-card .den-btn",
    [...TYPE, ...BOX, "borderTopLeftRadius"],
    { state: "drawer" },
  ],
  [
    "drawer group heading",
    ".grp h4",
    ".den-grp h3",
    [...TYPE, "marginBottom"],
    { state: "drawer" },
  ],
  [
    "drawer service row",
    ".svl button",
    ".den-svl button",
    [...TYPE, ...BOX, "columnGap", "borderTopLeftRadius"],
    { state: "drawer" },
  ],
  [
    "drawer service ms",
    ".svl .ms",
    ".den-svl .den-ms",
    ["fontSize", "@color=--faint"],
    { state: "drawer" },
  ],
  [
    "drawer scrim",
    ".scrim",
    ".den-scrim",
    ["backgroundColor"],
    { state: "drawer" },
  ],
  [
    "palette",
    ".pal",
    ".den-pal",
    [
      "width",
      "borderTopLeftRadius",
      "borderTopWidth",
      "@below-top=12vh",
      "@bg=--raised",
    ],
    { state: "palette" },
  ],
  [
    "palette input",
    ".pal input",
    ".den-pal input",
    [...TYPE, ...BOX, "borderBottomWidth"],
    { state: "palette" },
  ],
  [
    "palette list",
    ".pal ul",
    ".den-pal ul",
    ["paddingTop", "paddingLeft", "maxHeight"],
    { state: "palette" },
  ],
  [
    "palette row",
    ".pal li",
    ".den-pal li",
    [...TYPE, ...BOX, "columnGap", "borderTopLeftRadius"],
    { state: "palette" },
  ],
  [
    "palette row (selected)",
    '.pal li[aria-selected="true"]',
    '.den-pal li[aria-selected="true"]',
    ["@bg=--accent 16%"],
    { state: "palette" },
  ],
  [
    "palette kind",
    ".pal li .kind",
    ".den-pal li .den-kind",
    [...TYPE, "@color=--faint"],
    { state: "palette" },
  ],
  [
    "palette foot",
    ".pal .foot",
    ".den-pal .den-foot",
    ["fontSize", "paddingTop", "paddingLeft", "columnGap", "borderTopWidth"],
    { state: "palette" },
  ],
  [
    "rail",
    ".rail",
    ".den-rail",
    [
      "width",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "borderRightWidth",
    ],
  ],
  [
    "group heading (first)",
    ".rail > .gh:first-child",
    ".den-rail > .den-rail-group:first-child > .den-gh",
    [...TYPE, ...BOX],
  ],
  [
    "group heading",
    ".rail > .gh:nth-of-type(2)",
    ".den-rail > .den-rail-group:nth-child(2) > .den-gh",
    [...TYPE, ...BOX],
  ],
  [
    "rail item",
    `.ni[data-nav="${ITEM}"]`,
    `.den-ni[data-nav="${ITEM}"]`,
    [...TYPE, ...BOX, "columnGap", "borderTopLeftRadius"],
  ],
  [
    "rail item (hover)",
    `.ni[data-nav="${ITEM}"]`,
    `.den-ni[data-nav="${ITEM}"]`,
    ["fontWeight", "height", "@bg=--sunken", "@color=--text"],
    { state: "hover" },
  ],
  [
    "rail item (current)",
    '.ni[aria-current="page"]',
    '.den-ni[aria-current="page"]',
    [...TYPE, ...BOX, "@color=--text"],
  ],
  [
    "current bar",
    '.ni[aria-current="page"]',
    '.den-ni[aria-current="page"]',
    ["width", "left", "top", "bottom", "borderTopLeftRadius", "@bg=--accent"],
    { pseudo: "::before" },
  ],
  [
    "rail icon",
    `.ni[data-nav="${ITEM}"] svg`,
    `.den-ni[data-nav="${ITEM}"] svg`,
    ["width", "height", "strokeWidth"],
  ],
  [
    "rail label",
    `.ni[data-nav="${ITEM}"] .lbl`,
    `.den-ni[data-nav="${ITEM}"] .den-lbl`,
    ["fontSize", "fontWeight", "lineHeight"],
  ],
  [
    "badge",
    '.ni[data-nav="services"] .bdg',
    '.den-ni[data-nav="services"] .den-bdg',
    [
      ...TYPE,
      "paddingLeft",
      "paddingRight",
      "height",
      "borderTopLeftRadius",
      "@color=--bad",
    ],
  ],
  [
    "pinned row",
    ".ni[data-svc]",
    ".den-ni[data-pin]",
    [...TYPE, ...BOX, "columnGap"],
  ],
  [
    "pinned dot",
    ".ni[data-svc] .dot",
    ".den-ni[data-pin] .den-dot",
    ["width", "height", "marginLeft", "marginRight"],
  ],
  [
    "pinned label",
    ".ni[data-svc] .lbl",
    ".den-ni[data-pin] .den-lbl",
    ["fontSize", "lineHeight"],
  ],
  [
    "dock",
    ".dock",
    ".den-dock",
    ["borderTopWidth", "@bg=--surface"],
    { state: "dock" },
  ],
  [
    "dock bar",
    ".dock .bar",
    ".den-dock .den-bar",
    [...BOX, "columnGap", "fontSize", "@color=--muted"],
    { state: "dock" },
  ],
  [
    "dock title",
    ".dock .bar b",
    ".den-dock .den-bar b",
    ["fontWeight", "fontSize", "@color=--text"],
    { state: "dock" },
  ],
  [
    "dock runs",
    ".dock .runs",
    ".den-dock .den-runs-l",
    ["columnGap"],
    { state: "dock" },
  ],
  [
    "run tab",
    ".dock .rtab",
    ".den-dock .den-rtab",
    [
      ...TYPE,
      ...BOX,
      "columnGap",
      "borderTopLeftRadius",
      "borderTopWidth",
      "@bg=--bg",
    ],
    { state: "dock" },
  ],
  [
    "run tab dot (running)",
    ".dock .rtab .dot.run",
    ".den-dock .den-rtab .den-dot.run",
    ["width", "height", "@bg=--accent", "animationDuration"],
    { state: "dock" },
  ],
  [
    "dock toggle",
    '.dock [data-act="dock"]',
    '.den-dock [data-act="dock"]',
    [...TYPE, ...BOX, "borderTopLeftRadius", "@color=--muted"],
    { state: "dock" },
  ],
  [
    "dock output",
    ".dock pre",
    ".den-dock pre",
    [
      "height",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "fontSize",
      "lineHeight",
      "borderTopWidth",
      "@bg=--sunken",
      "@color=--muted",
    ],
    { state: "dock" },
  ],
  ["collapsed rail", ".rail", ".den-rail", ["width"], { state: "collapsed" }],
  [
    "collapsed item",
    `.ni[data-nav="${ITEM}"]`,
    `.den-ni[data-nav="${ITEM}"]`,
    ["width", "height", "paddingLeft"],
    { state: "collapsed" },
  ],
];

const SETTINGS_PAIRS = [
  [
    "main padding",
    ".main",
    "#den-content",
    ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"],
  ],
  ["page header", ".ph", ".ph", ["columnGap", "marginBottom"]],
  [
    "page title",
    ".ph h1",
    ".ph h1",
    ["fontSize", "fontWeight", "lineHeight", "marginTop", "marginBottom"],
  ],
  [
    "page sub line",
    ".ph .sub",
    ".ph .sub",
    ["fontSize", "marginTop", "@color=--muted"],
  ],
  [
    "search",
    '.ph input[type="search"]',
    "#set-q",
    [
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "width",
      "borderTopWidth",
      "borderTopLeftRadius",
      "@bg=--surface",
      "@color=--text",
    ],
    {
      inject: [
        ".ph",
        '<div class="act"><input type="search" placeholder="Search"></div>',
      ],
    },
  ],
  ["sections", ".set", ".set", ["rowGap", "maxWidth"]],
  [
    "section",
    ".set section",
    ".set section",
    [
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "borderTopWidth",
      "borderTopLeftRadius",
      "@bg=--surface",
    ],
  ],
  [
    "section heading",
    ".set h3",
    ".set h3",
    ["fontSize", "fontWeight", "marginTop", "marginBottom"],
  ],
  [
    "section text",
    ".set section > p",
    ".set section > p",
    ["fontSize", "marginBottom", "@color=--muted"],
  ],
  [
    "segmented",
    ".set .seg",
    ".set .seg",
    ["borderTopWidth", "borderTopLeftRadius", "height"],
  ],
  [
    "segment",
    ".set .seg button",
    ".set .seg button",
    [
      "fontSize",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "@color=--muted",
    ],
  ],
  [
    "segment (pressed)",
    '.set .seg button[aria-pressed="true"]',
    '.set .seg button[aria-pressed="true"]',
    ["fontWeight", "@color=--text"],
  ],
  [
    "row",
    ".set section .row",
    ".set .set-row .row",
    ["columnGap", "paddingTop", "paddingBottom"],
    {
      inject: [
        ".set section",
        '<div class="row"><span class="l">Mode</span><span>x</span></div>',
      ],
    },
  ],
  [
    "row label",
    ".set section .row .l",
    ".set .set-row .row .l",
    ["width", "fontSize", "@color=--muted"],
    {
      inject: [
        ".set section",
        '<div class="row"><span class="l">Mode</span><span>x</span></div>',
      ],
    },
  ],
  [
    "swatches",
    ".swatches",
    ".swatches",
    ["columnGap", "marginTop", "paddingBottom"],
  ],
  [
    "swatch",
    ".sw",
    ".sw",
    ["width", "height", "borderTopLeftRadius", "borderTopWidth"],
  ],
  ["swatch label", ".sw span", ".sw span", ["fontSize", "top"]],
  [
    "navigation item",
    ".navlist .it",
    ".navlist .it",
    [
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "columnGap",
      "borderTopLeftRadius",
      "borderTopWidth",
      "@bg=--bg",
    ],
  ],
  [
    "navigation button",
    ".navlist .btn.sm",
    ".navlist .btn.sm",
    [
      "fontSize",
      "paddingTop",
      "paddingRight",
      "paddingBottom",
      "paddingLeft",
      "borderTopLeftRadius",
    ],
  ],
];
if (PAGE === "/settings") PAIRS.push(...SETTINGS_PAIRS);

const HEADER_PAIRS = [
  PAGE === "/edge"
    ? [
        "main padding",
        ".main",
        "#den-content",
        ["paddingTop", "paddingRight", "paddingLeft"],
      ]
    : [
        "page header inset",
        ".main",
        "#den-content > .ph",
        ["paddingTop", "paddingRight", "paddingLeft"],
      ],
  ["page header", ".ph", "#den-content > .ph", ["columnGap", "marginBottom"]],
  [
    "page title",
    ".ph h1",
    "#den-content > .ph h1",
    ["fontSize", "fontWeight", "lineHeight", "marginTop", "marginBottom"],
  ],
  [
    "page sub line",
    ".ph .sub",
    "#den-content > .ph .sub",
    ["fontSize", "lineHeight", "marginTop", "@color=--muted"],
  ],
];
if (PAGE !== "/settings") PAIRS.push(...HEADER_PAIRS);

const ALLOWLIST = {
  "menu item (checked ✓)|content":
    'the ✓ has alt text "" (content: "✓" / ""): drawn, not read; aria-checked says it (SA dev.18)',
  "run tab|paddingRight":
    "22px, not 8px: room for the tab's × (a run closes from its tab, as Local Dev's tabs did; the prototype's runs can't close)",
};

const UNPAIRED = {
  "R23 Graph page Maximize (⤢ in the zoom group, F, Esc restores)":
    "Ward QA 2026-11-05: room for the graph; the prototype has no maximize control",
  "R23 Workspaces list collapses to a 40px strip (« / »)":
    "Ward QA 2026-11-05: room for the table; the prototype's list does not collapse",
  "R16a runs dock starts collapsed; open/closed and height are user prefs":
    "Ward QA 2026-11-05: a run starting never opens it (the chip pulses, its tab appears); measured open, as the prototype draws it",
  "R22 Graph page: the graph itself (toolbar, canvas, zoom, details panel)":
    "Ward 2026-11-05: a separate full-width Graph page; the prototype's Graph page is a placeholder (its header only, measured above)",
  "R24 Workspaces (/): the workspace header (Open in Graph →, ⋯), the action row and the repo table":
    "Ward 2026-11-05: an ops page; the prototype's Overview has no workspace header or repo table. The table uses the prototype's Services table styles (table.svc: 11px mono heads, 7px/12px cells, a sunken group row); the rail, the top bar and the page header are measured above",
  "R21a Settings: the page header (search) and the category list are sticky":
    "Ward QA 2026-11-05: they stay put while the rows scroll; sizes unchanged",
};

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
function compare(prop, a, b) {
  if (prop.startsWith("@")) return a === b;
  const na = num(a);
  const nb = num(b);
  if (na == null || nb == null) return a === b;
  const tol = ["fontSize", "letterSpacing"].includes(prop) ? 0.5 : 1;
  return Math.abs(na - nb) <= tol;
}

async function measure(p, sel, props, pseudo, anchor) {
  return p.evaluate(
    ({ sel, props, pseudo, anchor }) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el, pseudo || null);
      const r = el.getBoundingClientRect();
      const token = (name) => {
        const probe = document.createElement("span");
        const [tok, pct] = name.split(" ");
        probe.style.backgroundColor = pct
          ? `color-mix(in srgb, var(${tok}) ${pct}, transparent)`
          : `var(${tok})`;
        (el.matches("input, textarea, select, img")
          ? el.parentElement
          : el
        ).appendChild(probe);
        const c = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return c;
      };
      const out = {};
      for (const prop of props) {
        if (prop.startsWith("@below-top")) {
          const want = Math.round(window.innerHeight * 0.12);
          const got = Math.round(r.top);
          out[prop] = Math.abs(got - want) <= 1 ? "12vh" : `${got}px`;
        } else if (prop.startsWith("@below")) {
          const btn = document.querySelector(
            anchor ?? '[aria-expanded="true"], [data-pop="ws"]',
          );
          const gap = btn
            ? Math.round(r.top - btn.getBoundingClientRect().bottom)
            : null;
          out[prop] = gap === 6 ? "6px below" : `${gap}px below`;
        } else if (prop.startsWith("@")) {
          const [what, tok] = prop.slice(1).split("=");
          const got = what === "bg" ? cs.backgroundColor : cs.color;
          out[prop] = got === token(tok) ? "matches " + tok : `${got} ≠ ${tok}`;
        } else if (prop === "height" && !pseudo)
          out[prop] = r.height.toFixed(1) + "px";
        else if (prop === "width" && !pseudo)
          out[prop] = r.width.toFixed(1) + "px";
        else out[prop] = cs[prop];
      }
      return out;
    },
    { sel, props, pseudo, anchor: anchor ?? null },
  );
}

async function openProto(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  await ctx.addInitScript(
    ({ brand, mode }) => {
      localStorage.setItem("denshell.brand", JSON.stringify(brand));
      localStorage.setItem("denshell.mode", JSON.stringify(mode));
      localStorage.setItem("denshell.collapsed", "false");
    },
    { brand: BRAND, mode: MODE },
  );
  if (!args["proto-fonts"])
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(path.resolve(args.proto)).href);
  await p.waitForSelector(".rail .ni");
  await p.evaluate(() => {
    const s = DATA.services[0];
    localStorage.setItem(
      "denshell.pins",
      JSON.stringify([`${s.repo}/${s.service}`]),
    );
  });
  await p.reload();
  await p.waitForSelector(".rail .ni[data-svc]");
  const id = PROTO_PAGE[PAGE] ?? "services";
  await p.click(`.ni[data-nav="${id}"]`).catch(() => {});
  await p.waitForTimeout(150);
  return { ctx, p };
}

async function openReal(browser, width) {
  const ctx = await browser.newContext({
    viewport: { width, height: 800 },
    colorScheme: MODE,
  });
  await postSettings({ shell: { collapsed: false } });
  const p = await ctx.newPage();
  const real = await (await fetch(`${REAL}/api/health`)).json().catch(() => []);
  const rows = real.map((r, i) => ({
    ...r,
    ok: i !== 1,
    status: 200,
    url: `http://${r.repo}/healthz`,
    checkType: "http",
  }));
  const sse =
    rows
      .map((r) => `data: ${JSON.stringify({ type: "result", result: r })}\n\n`)
      .join("") + 'data: {"type":"done"}\n\n';
  await p.route("**/api/health/stream**", (r) =>
    r.fulfill({ status: 200, contentType: "text/event-stream", body: sse }),
  );
  await p.route(/\/api\/health(\?|$)/, (r) => r.fulfill({ json: rows }));
  await p.route("**/api/sudo-password/status", (r) =>
    r.fulfill({ json: { set: false, passwordless: false } }),
  );
  await p.route("**/api/sudo-password/vault-status", (r) =>
    r.fulfill({ json: { opAvailable: false, hasStored: false } }),
  );
  await p.goto(REAL + PAGE);
  await p.waitForSelector(".den-rail .den-ni");
  await p.waitForTimeout(1800);
  await p.evaluate(() => window.closeChangelog?.());
  await p.evaluate(() => document.activeElement?.blur());
  await p.waitForSelector("#ws-pill:not([hidden])").catch(() => {});
  await p.evaluate(() => {
    const pip = document.getElementById("v-pip");
    if (pip) pip.style.display = "block";
  });
  await p.waitForTimeout(200);
  return { ctx, p };
}

async function main() {
  const browser = await chromium.launch();
  let restoreTheme = null;
  if (args.theme) {
    const cur = await (await fetch(`${REAL}/api/settings`)).json();
    restoreTheme = cur.appearance?.theme ?? null;
    await postSettings({ appearance: { theme: args.theme, mode: MODE } });
  }
  const rows = [];
  let failed = 0;
  try {
    for (const width of WIDTHS) {
      const proto = await openProto(browser, width);
      const real = await openReal(browser, width);
      if (args.shots) {
        await sideBySide(browser, proto.p, real.p, width);
        await openMenus(proto.p, real.p);
        await sideBySide(browser, proto.p, real.p, width, "-menu");
        await closeMenus(proto.p, real.p);
        for (const state of Object.keys(OVERLAYS)) {
          await openOverlay(proto.p, real.p, state);
          await sideBySide(browser, proto.p, real.p, width, `-${state}`);
          await closeMenus(proto.p, real.p);
        }
        await openDock(proto.p, real.p);
        await sideBySide(browser, proto.p, real.p, width, "-dock");
        await closeDock(proto.p, real.p);
      }
      for (const [name, ps, rs, props, opts = {}] of PAIRS) {
        if (opts.state === "collapsed") await toggleRail(proto.p, real.p);
        if (opts.state === "hover") {
          await proto.p.hover(ps);
          await real.p.hover(rs);
        }
        if (opts.state === "menu") await openMenus(proto.p, real.p);
        if (opts.state === "dock") await openDock(proto.p, real.p);
        if (OVERLAYS[opts.state])
          await openOverlay(proto.p, real.p, opts.state);
        if (opts.inject)
          await proto.p.evaluate(([parent, html]) => {
            const host = document.querySelector(parent);
            if (host && !host.querySelector("[data-fid]")) {
              const box = document.createElement("div");
              box.dataset.fid = "1";
              box.innerHTML = html;
              host.append(...box.children);
              host.dataset.fid = "1";
            }
          }, opts.inject);
        const a = await measure(
          proto.p,
          ps,
          props,
          opts.pseudo,
          opts.anchor?.[0],
        );
        const b = await measure(
          real.p,
          rs,
          props,
          opts.pseudo,
          opts.anchor?.[1],
        );
        if (opts.state === "hover") {
          await proto.p.mouse.move(0, 0);
          await real.p.mouse.move(0, 0);
        }
        if (opts.state === "menu" || OVERLAYS[opts.state])
          await closeMenus(proto.p, real.p);
        if (opts.state === "dock") await closeDock(proto.p, real.p);
        if (opts.state === "collapsed") await toggleRail(proto.p, real.p);
        for (const prop of props) {
          const pv = a ? a[prop] : "missing";
          const rv = b ? b[prop] : "missing";
          const same = a && b && compare(prop, pv, rv);
          const allowed = ALLOWLIST[`${name}|${prop}`];
          const ok = same || !!allowed;
          if (!ok) failed++;
          rows.push({
            width,
            pair: name,
            prop,
            proto: pv,
            real: rv,
            result: same ? "ok" : allowed ? "allowed: " + allowed : "FAIL",
          });
        }
      }
      await proto.ctx.close();
      await real.ctx.close();
    }
  } finally {
    if (args.theme) await postSettings({ appearance: { theme: restoreTheme } });
    await browser.close();
  }
  const w = (s, n) => String(s).padEnd(n).slice(0, n);
  console.log(
    `shell fidelity: ${PAGE}, prototype brand ${BRAND}, real theme ${args.theme ?? "(current)"}, ${MODE}`,
  );
  console.log(
    w("width", 6) +
      w("pair", 24) +
      w("prop", 22) +
      w("prototype", 26) +
      w("real", 26) +
      "result",
  );
  for (const r of rows)
    console.log(
      w(r.width, 6) +
        w(r.pair, 24) +
        w(r.prop, 22) +
        w(r.proto, 26) +
        w(r.real, 26) +
        r.result,
    );
  console.log("deviations with no pair (each with its reason):");
  for (const [what, why] of Object.entries(UNPAIRED))
    console.log(`  ${what}: ${why}`);
  console.log(`${rows.length} checks, ${failed} failed`);
  if (args.json) fs.writeFileSync(args.json, JSON.stringify(rows, null, 2));
  process.exit(failed ? 1 : 0);
}

async function openMenus(protoPage, realPage) {
  await protoPage.click('.scope [data-pop="ws"]');
  await realPage.click("#ws-pill");
  await protoPage.waitForSelector(".pop");
  await realPage.waitForSelector(".den-pop");
  await protoPage.mouse.move(0, 0);
  await realPage.mouse.move(0, 0);
  await realPage.evaluate(() => document.querySelector(".den-pop")?.focus());
}
async function closeMenus(protoPage, realPage) {
  await protoPage.keyboard.press("Escape");
  await realPage.keyboard.press("Escape");
  await protoPage.waitForTimeout(50);
}

async function toggleRail(protoPage, realPage) {
  await protoPage.click('[data-act="collapse"]');
  await Promise.all([
    realPage
      .waitForResponse(
        (r) =>
          r.url().endsWith("/api/settings") && r.request().method() === "POST",
        { timeout: 5000 },
      )
      .catch(() => {}),
    realPage.click('.den-rail [data-act="collapse"]'),
  ]);
  await protoPage.waitForTimeout(100);
  await realPage.waitForTimeout(100);
}

const OVERLAYS = {
  user: ['[data-pop="user"]', ".pop", "#appearance-btn", ".den-pop"],
  lock: ['[data-pop="lock"]', ".pop form", "#den-lock", "#den-lock-pop form"],
  drawer: ['[data-act="status"]', ".drawer", "#den-status", ".den-drawer"],
  palette: ['[data-act="palette"]', ".pal", "#den-search", ".den-pal"],
};
async function openOverlay(protoPage, realPage, state) {
  const [pOpen, pWait, rOpen, rWait] = OVERLAYS[state];
  await protoPage.click(pOpen);
  await realPage.click(rOpen);
  await protoPage.waitForSelector(pWait);
  await realPage.waitForSelector(rWait);
  await protoPage.mouse.move(0, 0);
  await realPage.mouse.move(0, 0);
  await protoPage.waitForTimeout(50);
}

async function openDock(protoPage, realPage) {
  await protoPage.evaluate(() => {
    /* global S, renderDock, renderTop */
    S.runs = [
      {
        id: 1,
        label: "restart shop/web",
        done: false,
        lines: ["$ den restart shop/web", "› resolving manifest… ok"],
      },
    ];
    S.runSel = 1;
    S.dockOpen = true;
    renderDock();
    renderTop();
  });
  await realPage.evaluate(() => {
    const r = window.denShell.runs;
    r.start("fid", "restart shop/web");
    r.append("fid", "$ den restart shop/web");
    r.append("fid", "› resolving manifest… ok");
    r.show();
  });
  await protoPage.waitForSelector(".dock pre");
  await realPage.waitForSelector(".den-dock pre");
  await protoPage.mouse.move(0, 0);
  await realPage.mouse.move(0, 0);
  await realPage.waitForTimeout(50);
}
async function closeDock(protoPage, realPage) {
  await protoPage.evaluate(() => {
    S.runs = [];
    S.runSel = null;
    S.dockOpen = false;
    renderDock();
    renderTop();
  });
  await realPage.evaluate(() => {
    window.denShell.runs.remove("fid");
    window.denShell.runs.hide();
  });
}

async function sideBySide(browser, protoPage, realPage, width, suffix = "") {
  fs.mkdirSync(args.shots, { recursive: true });
  const a = (await protoPage.screenshot()).toString("base64");
  const b = (await realPage.screenshot()).toString("base64");
  const ctx = await browser.newContext({
    viewport: { width: width * 2 + 24, height: 860 },
  });
  const p = await ctx.newPage();
  await p.setContent(
    `<body style="margin:0;background:#888;display:flex;gap:24px;font:12px sans-serif">` +
      `<figure style="margin:0"><figcaption style="padding:4px">prototype (${BRAND})</figcaption><img src="data:image/png;base64,${a}"></figure>` +
      `<figure style="margin:0"><figcaption style="padding:4px">Den (${args.theme ?? "theme"})</figcaption><img src="data:image/png;base64,${b}"></figure></body>`,
  );
  const name = `${PAGE.replace(/\W+/g, "") || "home"}-${width}-${BRAND}-${MODE}${suffix}.png`;
  await p.screenshot({ path: path.join(args.shots, name), fullPage: true });
  await ctx.close();
}

await main();
