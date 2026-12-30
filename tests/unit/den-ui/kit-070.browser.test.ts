import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import {
  searchSlot,
  versionSlotW,
} from "../../../packages/den-ui/inventory/nav-inventory.js";
import { enText } from "../server/helpers/en-catalog.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const browsers: Record<string, Browser> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const [name, kind] of [
      ["chromium", pw.chromium],
      ["webkit", pw.webkit],
    ] as const)
      browsers[name] = await launchBrowser(kind);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers) });
}, 60_000);

const STYLES = ["tokens", "fonts", "base", "shell", "report", "dialog"];

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
${STYLES.map((s) => `<link rel="stylesheet" href="/kit/${s}.css">`).join("\n")}
<style>body { margin: 0; }</style>
</head>
<body class="den-has-shell"><div class="den-shell" id="den-shell"></div>
<main id="den-content"><p><button type="button" id="host-btn">Elsewhere</button></p></main>
<script type="module" src="/app.js"></script>
</body></html>`;

const APP = `
// Safari on macOS doesn't focus a button on a click: neither does this page.
document.addEventListener("mousedown", (e) => {
  if (e.target.closest && e.target.closest("button") && !e.target.closest(".den-bell-pop")) e.preventDefault();
}, true);
import DenUI from "/kit/kit.js";
const q = new URLSearchParams(location.search);
window.log = { search: [], account: 0, events: 0, opened: 0, closed: 0, picks: [], waited: 0 };
DenUI.configure({ lang: "en", product: { name: "Acme" } });
const items = q.get("items") === "0" ? [] : [
  { id: "a", text: "Build finished", href: "#build", time: "2 min" },
  { id: "b", text: "Agent is waiting", href: "#agent", time: "now", read: true },
];
const model = {
  product: { name: "Acme", version: "1.0.0", mark: { text: "A", label: "Acme" } },
  groups: [{ id: "work", label: "Work" }],
  nav: [{ id: "home", label: "Home", href: "/", group: "work", icon: "home", current: true }],
};
if (!q.has("bare")) {
  const many = ["Garden", "Orchard", "Meadow", "Forest", "River", "Harbor", "Valley", "Ridge"];
  const projects = q.has("many")
    ? many.map((n, i) => ({ label: n, href: "#" + n.toLowerCase(), current: i === 0 }))
    : [
        { label: "Garden", href: "#garden", current: true },
        { label: "Orchard", href: "#orchard" },
      ];
  // ?ja: Japanese project names on a dark page (issue 898's cases).
  if (q.has("ja")) {
    projects.splice(0, projects.length,
      { label: "庭づくりの四半期計画プロジェクト", href: "#garden", current: true },
      { label: "果樹園", href: "#orchard" });
    document.documentElement.lang = "ja";
    document.documentElement.dataset.mode = "dark";
  }
  // ?long: a host's long names (issue 303): 54+ characters each.
  const long = q.has("long");
  const crumbs = [
    { key: "org", label: "Company", value: long ? "The North Country Cooperative of Gardeners and Growers" : "North Co" },
    { key: "ws", label: "Project", value: long ? "The Quarterly Planning Project With A Very Long Name Too" : "Garden", menu: projects,
      ...(q.has("filter") ? { filter: Number(q.get("filter")) } : {}),
      ...(q.has("nofilter") ? { filter: false } : {}) },
  ];
  if (q.has("narrow"))
    crumbs.splice(0, crumbs.length,
      { key: "org", label: "Company", value: "Fixture company name", optional: true,
        ...(q.has("menuopt") ? { menu: '<a href="#other" role="menuitem">Other company</a>' } : {}) },
      { key: "ws", label: "Project", value: q.get("narrow") === "long" ? "Quarterly planning for the north garden" : "All projects", menu: projects });
  if (!q.has("noenv") && !q.has("narrow")) crumbs.push({ key: "env", label: "Env", value: "local", menu: '<a href="#staging" role="menuitem">staging</a>' });
  model.slots = {
    start: DenUI.scopeHtml({ crumbs }) + DenUI.searchHtml(),
    bell: DenUI.bellButtonHtml({ count: Number(q.get("count") ?? 2) }),
    account: DenUI.appearanceButtonHtml(),
  };
  // ?chips: a host's own chips in the end slot (issue 303).
  if (q.has("chips"))
    model.slots.end =
      '<button type="button" class="den-chip" id="host-a"><span class="den-dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:currentColor"></span><span>12 of 12 services up</span></button>' +
      '<a class="den-chip" id="host-b" href="#runs"><span>Runs</span></a>';
  // ?longname: a long install name.
  if (q.has("longname")) model.product = { ...model.product, name: "A Very Long Install Name For This Place And Then Some" };
  // ?longver: a long version (a dev build's) widens the kit's own chip.
  if (q.has("longver")) model.product = { ...model.product, version: "0.4.63-dev.12" };
  model.settings = { href: "#settings" };
  model.account = q.has("act")
    ? { name: "Ada Lovelace", login: "ada", action: true }
    : q.has("acctmenu")
      ? { name: "Ada Lovelace", login: "ada", menu: true }
      : { name: "Ada Lovelace", login: "ada", href: "#account" };
  model.hydrate = {
    search: { onActivate: (via) => window.log.search.push(via) },
    bell: {
      title: "Notifications",
      items: () => items,
      onOpen: () => window.log.opened++,
      onClose: () => window.log.closed++,
    },
    account: {
      onAction: () => window.log.account++,
      menu: () => ({
        name: "Ada Lovelace",
        login: "ada",
        items: [
          { label: "Sessions", href: "#sessions" },
          { label: "Sign out", action: { method: "post", url: "/out", csrf: "tok-1" } },
        ],
      }),
    },
    appearance: {
      menu: () => ({
        mode: "system",
        themes: [
          { value: "", label: "Org default (Plain)", selected: true },
          { value: "sea", label: "Sea" },
        ],
        languages: [
          { id: "en", name: "English", current: true },
          { id: "es", name: "Español" },
        ],
        items: [{ label: "All settings", href: "#all" }],
      }),
      onPick: (kind, value) => window.log.picks.push([kind, value]),
    },
  };
}
document.addEventListener("den-ui:search", () => window.log.events++);
// A host's own menu (its own rows and keys) given the kit's filter.
window.hostMenu = () => {
  const b = document.getElementById("host-btn");
  const m = document.createElement("div");
  m.className = "den-pop den-um";
  m.id = "host-menu";
  m.setAttribute("role", "menu");
  m.innerHTML = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta"]
    .map((w) => '<button type="button" class="den-mi" role="menuitem">' + w + "</button>")
    .join("");
  m.addEventListener("click", (e) => {
    const r = e.target.closest(".den-mi");
    if (r) { window.log.picks.push(["host", r.textContent]); m.remove(); }
  });
  m.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { window.log.picks.push(["host-esc"]); m.remove(); b.focus(); }
  });
  const field = DenUI.attachMenuFilter(m, {
    label: "Things",
    onClose: () => { window.log.picks.push(["closed"]); m.remove(); b.focus(); },
  });
  document.body.appendChild(m);
  field.focus();
};
window.shell = DenUI.mount(document.getElementById("den-shell"), model);
window.DenUI = DenUI;
window.ready = true;
`;

const posts: string[] = [];

async function open(
  b: Browser,
  query = "",
  width = 1280,
  touch = false,
): Promise<Page> {
  const ctx = await b.newContext({
    viewport: { width, height: 800 },
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE });
    if (u.pathname === "/out") {
      posts.push(`${r.request().method()} ${r.request().postData() ?? ""}`);
      return r.fulfill({ contentType: "text/html", body: "signed out" });
    }
    if (u.pathname === "/app.js")
      return r.fulfill({ contentType: "text/javascript", body: APP });
    const f = u.pathname.replace(/^\/kit\//, "");
    const file = path.join(SRC, f);
    if (u.pathname.startsWith("/kit/") && fs.existsSync(file))
      return r.fulfill({
        contentType: f.endsWith(".css")
          ? "text/css"
          : f.endsWith(".woff2")
            ? "font/woff2"
            : "text/javascript",
        body: fs.readFileSync(file),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/${query}`);
  await p.waitForFunction(
    () => (window as { ready?: boolean }).ready === true,
    undefined,
    { timeout: 10_000 },
  );
  return p;
}

const phoneBar = (p: Page) =>
  p.waitForFunction(
    () =>
      !!document.querySelector("[data-onerow]") &&
      !!document.querySelector("#den-rail #appearance-btn"),
    undefined,
    { timeout: 10_000 },
  );

const focused = (p: Page) =>
  p.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    if (!a) return null;
    return a.id || a.getAttribute("href") || a.tagName.toLowerCase();
  });

const log = (p: Page) =>
  p.evaluate(
    () =>
      (window as unknown as { log: Record<string, unknown> }).log as {
        search: string[];
        account: number;
        events: number;
        opened: number;
        closed: number;
      },
  );

for (const engine of ["chromium", "webkit"]) {
  describe(`den-ui 0.7.0 shell pieces (${engine})`, () => {
    it("draws the four pieces from the host's options", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      const got = await p.evaluate(() => {
        const top = document.querySelector(".den-top")!;
        const scope = top.querySelector(".den-scope");
        const crumbs = [...(scope?.querySelectorAll(".den-ib") ?? [])].map(
          (c) => ({
            tag: c.tagName.toLowerCase(),
            key: c.querySelector(".den-k")?.textContent,
            value: c.querySelector(".den-vn")?.textContent,
            menu: c.getAttribute("aria-haspopup"),
            caret: !!c.querySelector('[aria-hidden="true"]'),
          }),
        );
        const search = top.querySelector(".den-search");
        const bell = top.querySelector(".den-bell");
        const acct = document.querySelector(
          ".den-rail [data-den-account]",
        ) as HTMLAnchorElement | null;
        const order = [
          ...top.querySelectorAll(
            ":scope > .den-left > *, :scope > :not(.den-left)",
          ),
        ].map(
          (e) =>
            ["den-brand", "den-scope", "den-search"].find((c) =>
              e.classList.contains(c),
            ) ?? e.tagName.toLowerCase(),
        );
        return {
          group: scope?.getAttribute("role"),
          groupLabel: scope?.getAttribute("aria-label"),
          crumbs,
          keyCase: scope
            ? getComputedStyle(scope.querySelector(".den-k")!).textTransform
            : null,
          search: {
            tag: search?.tagName.toLowerCase(),
            ph: search?.querySelector(".den-search-ph")?.textContent,
            kbd: search?.querySelector("kbd")?.textContent,
            kbdInside: !!search?.contains(search.querySelector("kbd")),
            shortcuts: search?.getAttribute("aria-keyshortcuts"),
            name: search?.getAttribute("aria-label"),
          },
          bell: {
            popup: bell?.getAttribute("aria-haspopup"),
            expanded: bell?.getAttribute("aria-expanded"),
            badge: bell?.querySelector(".den-bell-n")?.textContent,
            badgeHidden: (bell?.querySelector(".den-bell-n") as HTMLElement)
              ?.hidden,
            name: bell?.getAttribute("aria-label"),
          },
          acct: acct
            ? {
                href: acct.getAttribute("href"),
                text: acct.textContent,
                inFoot:
                  !!acct.closest(".den-rail") &&
                  !acct.closest(".den-rail-group"),
              }
            : null,
          order,
        };
      });
      expect(got.group).toBe("group");
      expect(got.groupLabel).toBe("Scope");
      expect(got.crumbs).toEqual([
        {
          tag: "span",
          key: "Company",
          value: "North Co",
          menu: null,
          caret: false,
        },
        {
          tag: "button",
          key: "Project",
          value: "Garden",
          menu: "menu",
          caret: true,
        },
        {
          tag: "button",
          key: "Env",
          value: "local",
          menu: "menu",
          caret: true,
        },
      ]);
      expect(got.keyCase).toBe("uppercase");
      expect(got.search).toEqual({
        tag: "button",
        ph: "Search…",
        kbd: "⌘K",
        kbdInside: true,
        shortcuts: "Meta+K Control+K",
        name: "Search",
      });
      expect(got.bell).toEqual({
        popup: "dialog",
        expanded: "false",
        badge: "2",
        badgeHidden: false,
        name: "Notifications: 2 unread",
      });
      expect(got.acct).toEqual({
        href: "#account",
        text: "Ada Lovelace@ada",
        inFoot: true,
      });
      expect(got.order).toEqual(
        expect.arrayContaining(["den-brand", "den-scope", "den-search"]),
      );
      expect(got.order.indexOf("den-scope")).toBeGreaterThan(
        got.order.indexOf("den-brand"),
      );
      expect(got.order.indexOf("den-search")).toBe(
        got.order.indexOf("den-scope") + 1,
      );
      await p.context().close();
    });

    it("a piece left out draws nothing", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, "?bare");
      await expect(
        p.evaluate(() =>
          [
            ".den-scope",
            ".den-search",
            ".den-bell",
            ".den-bell-pop",
            "[data-den-account]",
          ].map((s) => document.querySelectorAll(s).length),
        ),
      ).resolves.toEqual([0, 0, 0, 0, 0]);
      await expect(
        p.evaluate(() => {
          const D = (
            window as unknown as {
              DenUI: Record<string, (o?: unknown) => string>;
            }
          ).DenUI;
          return [
            D.scopeHtml({ crumbs: [] }),
            D.scopeHtml(),
            D.accountHtml(null),
          ];
        }),
      ).resolves.toEqual(["", "", ""]);
      await p.context().close();
      const q = await open(b, "?noenv");
      await expect(
        q.evaluate(() => ({
          keys: [...document.querySelectorAll(".den-scope .den-k")].map(
            (k) => k.textContent,
          ),
          seps: document.querySelectorAll(".den-scope .den-sep").length,
        })),
      ).resolves.toEqual({ keys: ["Company", "Project"], seps: 2 });
      await q.context().close();
    });

    it("the search activates on a click, ⌘K and Ctrl-K", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      await p.locator(".den-search").click();
      await p.locator("#host-btn").focus();
      await p.keyboard.press("Meta+k");
      await p.keyboard.press("Control+k");
      await p.keyboard.press("Alt+Meta+k");
      const l = await log(p);
      expect(l.search).toEqual(["click", "key", "key"]);
      expect(l.events).toBe(3);
      await p.context().close();
    });

    it("the bell's badge: the count, 99+, none at 0", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, "?count=0");
      const badge = () =>
        p.evaluate(() => {
          const n = document.querySelector(".den-bell-n") as HTMLElement;
          return {
            text: n.textContent,
            hidden: n.hidden,
            shown: getComputedStyle(n).display !== "none",
            name: document
              .querySelector(".den-bell")!
              .getAttribute("aria-label"),
          };
        });
      await expect(badge()).resolves.toEqual({
        text: "",
        hidden: true,
        shown: false,
        name: "Notifications",
      });
      await p.evaluate(() =>
        (
          window as unknown as {
            shell: { bell: { setCount(n: number): void } };
          }
        ).shell.bell.setCount(120),
      );
      await expect(badge()).resolves.toEqual({
        text: "99+",
        hidden: false,
        shown: true,
        name: "Notifications: 120 unread",
      });
      await p.context().close();
    });

    it("the bell's panel: its rows, and the empty state", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      await p.locator(".den-bell").click();
      const pop = p.locator(".den-bell-pop");
      await pop.waitFor({ state: "visible" });
      await expect(
        p.evaluate(() => {
          const pop = document.querySelector(".den-bell-pop")!;
          return {
            role: pop.getAttribute("role"),
            name: document.getElementById(pop.getAttribute("aria-labelledby")!)
              ?.textContent,
            rows: [...pop.querySelectorAll(".den-bell-row")].map((r) => ({
              text: r.querySelector("a")?.textContent,
              href: r.querySelector("a")?.getAttribute("href"),
              read: r.classList.contains("read"),
            })),
            controls: document
              .querySelector(".den-bell")!
              .getAttribute("aria-controls"),
            id: pop.id,
          };
        }),
      ).resolves.toEqual({
        role: "dialog",
        name: "Notifications",
        rows: [
          { text: "Build finished", href: "#build", read: false },
          { text: "Agent is waiting", href: "#agent", read: true },
        ],
        controls: "den-bell-pop",
        id: "den-bell-pop",
      });
      await p.context().close();
      const q = await open(b, "?items=0&count=0");
      await q.locator(".den-bell").click();
      await q.locator(".den-bell-pop").waitFor({ state: "visible" });
      await expect(
        q.evaluate(() => ({
          empty: document.querySelector(".den-bell-pop .den-bell-empty")
            ?.textContent,
          rows: document.querySelectorAll(".den-bell-pop .den-bell-row").length,
        })),
      ).resolves.toEqual({ empty: "Nothing new.", rows: 0 });
      await q.context().close();
    });

    it("the bell opens and closes: Esc, a click outside, the bell again; focus goes back to the bell", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      const bell = p.locator(".den-bell");
      const pop = p.locator(".den-bell-pop");
      await bell.click();
      await pop.waitFor({ state: "visible" });
      await expect(bell.getAttribute("aria-expanded")).resolves.toBe("true");
      await expect(focused(p)).resolves.toBe("#build");
      await p.keyboard.press("Escape");
      await pop.waitFor({ state: "hidden" });
      await expect(bell.getAttribute("aria-expanded")).resolves.toBe("false");
      await expect(focused(p)).resolves.toBe("den-bell");
      await bell.click();
      await pop.waitFor({ state: "visible" });
      await bell.click();
      await pop.waitFor({ state: "hidden" });
      await bell.click();
      await pop.waitFor({ state: "visible" });
      await p.locator("#den-content").click({ position: { x: 600, y: 400 } });
      await pop.waitFor({ state: "hidden" });
      const l = await log(p);
      expect([l.opened, l.closed]).toEqual([3, 3]);
      await p.context().close();
    });

    it("keyboard: Tab reaches the crumbs, the search and the bell; menus and the bell open and close by key", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      const tab = engine === "webkit" ? "Alt+Tab" : "Tab";
      await p.locator(".den-brand").focus();
      const seen: (string | null)[] = [];
      for (let i = 0; i < 5; i++) {
        await p.keyboard.press(tab);
        seen.push(await focused(p));
      }
      expect(seen).toEqual([
        "den-scope-ws",
        "den-scope-env",
        "den-search",
        "button",
        "den-bell",
      ]);
      await p.locator("#den-search").focus();
      await p.keyboard.press("Enter");
      expect((await log(p)).search).toEqual(["click"]);
      const ws = p.locator("#den-scope-ws");
      await ws.focus();
      await p.keyboard.press("ArrowDown");
      await expect(ws.getAttribute("aria-expanded")).resolves.toBe("true");
      await expect(focused(p)).resolves.toBe("#garden");
      await p.keyboard.press("ArrowDown");
      await expect(focused(p)).resolves.toBe("#orchard");
      await p.keyboard.press("Escape");
      await expect(ws.getAttribute("aria-expanded")).resolves.toBe("false");
      await expect(focused(p)).resolves.toBe("den-scope-ws");
      await p.keyboard.press("Enter");
      await expect(
        p.evaluate(() =>
          [...document.querySelectorAll("#den-scope-ws-menu a")].map((a) => [
            a.getAttribute("role"),
            a.getAttribute("aria-current"),
          ]),
        ),
      ).resolves.toEqual([
        ["menuitem", "true"],
        ["menuitem", null],
      ]);
      await p.keyboard.press("Escape");
      await p.locator("#den-bell").focus();
      await p.keyboard.press("Enter");
      await p.locator(".den-bell-pop").waitFor({ state: "visible" });
      await expect(focused(p)).resolves.toBe("#build");
      await p.keyboard.press("Escape");
      await expect(focused(p)).resolves.toBe("den-bell");
      await p.context().close();
    });

    it("the account entry: a link, or an action", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      await p.locator("[data-den-account]").click();
      await expect(p.evaluate(() => location.hash)).resolves.toBe("#account");
      await expect(
        p.locator("[data-den-account]").getAttribute("title"),
      ).resolves.toBe("Ada Lovelace · @ada");
      await p.context().close();
      const q = await open(b, "?act");
      await expect(
        q.evaluate(() => document.querySelector("[data-den-account]")!.tagName),
      ).resolves.toBe("BUTTON");
      await q.locator("[data-den-account]").click();
      await q.locator("[data-den-account]").focus();
      await q.keyboard.press("Enter");
      expect((await log(q)).account).toBe(2);
      await q.context().close();
    });

    it("the theme button: one drawn icon, its menu, a pick, Esc and focus back", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      const btn = p.locator(".den-top .appearance-btn");
      await expect(
        btn.evaluate((e) => [
          e.getAttribute("aria-label"),
          e.getAttribute("title"),
          e.getAttribute("aria-haspopup"),
          [e.querySelectorAll("svg").length, (e.textContent ?? "").trim()],
          e === document.querySelector(".den-chips")!.lastElementChild,
        ]),
      ).resolves.toEqual([
        "Appearance",
        "Appearance and theme",
        "menu",
        [1, ""],
        true,
      ]);
      await btn.click();
      const menu = p.locator("#appearance-btn-menu");
      await menu.waitFor();
      await expect(btn.getAttribute("aria-expanded")).resolves.toBe("true");
      await expect(
        p.evaluate(() => {
          const m = document.querySelector("#appearance-btn-menu")!;
          return {
            heads: [...m.querySelectorAll(".den-ml")].map((h) => h.textContent),
            rows: [...m.querySelectorAll(".den-mi")].map((r) => [
              r.textContent,
              r.getAttribute("role"),
              r.getAttribute("aria-checked"),
            ]),
            focused: document.activeElement?.textContent,
            below:
              m.getBoundingClientRect().top >=
              document.querySelector(".appearance-btn")!.getBoundingClientRect()
                .bottom,
          };
        }),
      ).resolves.toEqual({
        heads: ["Appearance", "Theme", "Language"],
        rows: [
          ["System", "menuitemradio", "true"],
          ["Dark", "menuitemradio", "false"],
          ["Light", "menuitemradio", "false"],
          ["Org default (Plain)", "menuitemradio", "true"],
          ["Sea", "menuitemradio", "false"],
          ["English", "menuitemradio", "true"],
          ["Español", "menuitemradio", "false"],
          ["All settings", "menuitem", null],
        ],
        focused: "System",
        below: true,
      });
      await p.keyboard.press("ArrowDown");
      await p.keyboard.press("Enter");
      await menu.waitFor({ state: "detached" });
      expect((await log(p)).picks).toEqual([["mode", "dark"]]);
      await expect(focused(p)).resolves.toBe("appearance-btn");
      await btn.click();
      await menu.waitFor();
      await p.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
      await expect(focused(p)).resolves.toBe("appearance-btn");
      await expect(btn.getAttribute("aria-expanded")).resolves.toBe("false");
      await btn.click();
      await p.locator('.den-pop .den-mi[data-value="sea"]').click();
      await menu.waitFor({ state: "detached" });
      await btn.focus();
      await p.keyboard.press("ArrowUp");
      await menu.waitFor();
      await expect(focused(p)).resolves.toBe("#all");
      await p.locator("#den-content").click({ position: { x: 600, y: 400 } });
      await menu.waitFor({ state: "detached" });
      expect((await log(p)).picks).toEqual([
        ["mode", "dark"],
        ["theme", "sea"],
      ]);
      await p.context().close();
    });

    it("the version chip's pip, and the update-waiting pill beside it", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      const pip = () =>
        p.evaluate(
          () => getComputedStyle(document.getElementById("v-pip")!).display,
        );
      await expect(pip()).resolves.toBe("none");
      await p.evaluate(() =>
        (
          window as unknown as {
            DenUI: { version: { unread(on: boolean): void } };
          }
        ).DenUI.version.unread(true),
      );
      await expect(pip()).resolves.toBe("block");
      await p.evaluate(() => {
        const w = window as unknown as {
          log: { waited: number };
          DenUI: { version: { waiting(o: object | null): void } };
        };
        w.DenUI.version.waiting({
          label: "stale server",
          action: "Restart",
          name: "Stale server: restart",
          title: "Restart it",
          onClick: () => w.log.waited++,
        });
      });
      await expect(
        p.evaluate(() => {
          const s = document.getElementById("stale-pill")!;
          return {
            after:
              document.getElementById("version-pill")!.nextElementSibling === s,
            text: s.textContent,
            name: s.getAttribute("aria-label"),
            shown: getComputedStyle(s).display !== "none",
          };
        }),
      ).resolves.toEqual({
        after: true,
        text: "⚠ stale server · Restart",
        name: "Stale server: restart",
        shown: true,
      });
      await p.locator("#stale-pill").click();
      expect((await log(p)).waited).toBe(1);
      await p.evaluate(() =>
        (
          window as unknown as {
            DenUI: { version: { waiting(o: null): void } };
          }
        ).DenUI.version.waiting(null),
      );
      await expect(
        p.evaluate(
          () =>
            getComputedStyle(document.getElementById("stale-pill")!).display,
        ),
      ).resolves.toBe("none");
      await p.context().close();
    });

    it("the mark's layout is the kit's: a flex box, its image a 22px block", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      const r = await p.evaluate(() => {
        const D = (
          window as unknown as {
            DenUI: { markHtml: (m: { src: string; label: string }) => string };
          }
        ).DenUI;
        document.getElementById("den-mark")!.outerHTML = D.markHtml({
          src: "/kit/marks/den.svg",
          label: "Den",
        });
        const m = document.getElementById("den-mark")!;
        const img = m.querySelector("img")!;
        const box = img.getBoundingClientRect();
        return [
          getComputedStyle(m).display,
          getComputedStyle(m).alignItems,
          getComputedStyle(img).display,
          Math.round(box.width),
          Math.round(box.height),
        ];
      });
      expect(r).toEqual(["flex", "center", "block", 22, 22]);
      await p.context().close();
    });

    it("a phone's top bar: a wide host chip never squeezes the brand's mark", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      await p.setViewportSize({ width: 390, height: 844 });
      await phoneBar(p);
      const r = await p.evaluate(() => {
        const chips = document.querySelector(".den-top .den-chips")!;
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "den-chip";
        chip.textContent = "A host's very wide status chip, 12 of 12 up";
        chip.style.setProperty("min-width", "0");
        chip.style.setProperty("flex-shrink", "1");
        chip.style.setProperty("overflow", "hidden");
        chips.prepend(chip);
        const brand = document
          .querySelector(".den-brand")!
          .getBoundingClientRect();
        const mark = document
          .getElementById("den-mark")!
          .getBoundingClientRect();
        return {
          brand: brand.width,
          mark: mark.width,
          markRight: mark.right,
          brandRight: brand.right,
        };
      });
      expect(r.mark).toBeGreaterThan(0);
      expect(r.brand).toBeGreaterThanOrEqual(r.mark);
      expect(r.brandRight).toBeGreaterThanOrEqual(r.markRight);
      await p.context().close();
    });

    it("a phone's top bar: ☰, search and bell are 44px tap targets, on one line, and ◐ is one in the ☰ menu", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      await p.setViewportSize({ width: 390, height: 844 });
      await phoneBar(p);
      const r = await p.evaluate(() =>
        ["#den-menu-btn", ".den-search", "#den-bell", "#appearance-btn"].map(
          (sel) => {
            const el = document.querySelector(sel)!;
            const c = getComputedStyle(el);
            const box = el.getBoundingClientRect();
            const inBar = !!el.closest("[data-onerow]");
            return {
              sel,
              inBar,
              tall: parseFloat(c.minHeight) >= 44 && box.height >= 44,
              wide: (!inBar || parseFloat(c.minWidth) >= 44) && box.width >= 44,
              middle: Math.round(box.top + box.height / 2),
            };
          },
        ),
      );
      for (const { sel, inBar, tall, wide } of r)
        expect([sel, inBar, tall, wide]).toEqual([
          sel,
          sel !== "#appearance-btn",
          true,
          true,
        ]);
      const bar = r.filter((x) => x.inBar);
      expect(bar).toHaveLength(3);
      expect(new Set(bar.map((x) => x.middle)).size).toBe(1);
      await p.context().close();
    });

    it.each([
      [960, "short", ""],
      [1100, "short", ""],
      [960, "long", ""],
      [960, "long", "&menuopt"],
    ])(
      "issue 1080 at %ipx, a %s last value%s: the crumbs never draw over each other or under the search",
      async (width, last, more) => {
        const b = browsers[engine];
        if (!b) return;
        const p = await open(b, `?narrow=${last}${more}`, width);
        const spans = await p.evaluate(() => {
          const shown = (el: Element) => {
            const r = el.getBoundingClientRect();
            return (
              r.width > 1 &&
              r.height > 1 &&
              getComputedStyle(el).visibility !== "hidden"
            );
          };
          const span = (part: Element) => {
            let l = Infinity;
            let r = -Infinity;
            for (const el of [part, ...part.querySelectorAll("*")]) {
              if (!shown(el)) continue;
              let { left, right } = el.getBoundingClientRect();
              for (
                let a = el.parentElement;
                a && part.contains(a) && a !== part.parentElement;
                a = a.parentElement
              ) {
                if (getComputedStyle(a).overflowX === "visible") continue;
                const c = a.getBoundingClientRect();
                left = Math.max(left, c.left);
                right = Math.min(right, c.right);
              }
              if (right <= left) continue;
              l = Math.min(l, left);
              r = Math.max(r, right);
            }
            return [l, r];
          };
          const scope = document.querySelector(
            '[data-nav-role="crumb"]',
          )!.parentElement!;
          const parts = [...scope.children].filter(shown);
          parts.push(document.getElementById("den-search")!);
          return parts.map((el) => [
            el.id || el.className,
            ...span(el).map((x) => Math.round(x * 10) / 10),
          ]);
        });
        expect(spans.length).toBeGreaterThan(2);
        for (let i = 0; i + 1 < spans.length; i++) {
          const [a, , aRight] = spans[i] as [string, number, number];
          const [bName, bLeft] = spans[i + 1] as [string, number, number];
          expect([a, bName, aRight <= bLeft + 0.5]).toEqual([a, bName, true]);
        }
        if (more) {
          const org = p.locator('[data-scope="org"]');
          expect(await org.isVisible()).toBe(true);
          await org.click();
          await expect(org.getAttribute("aria-expanded")).resolves.toBe("true");
        }
        await p.context().close();
      },
    );

    it("one key cap: Report's ⌘⇧F and search's ⌘K are the same .den-kbd cap", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      const caps = await p.evaluate(() => {
        const look = (el: Element | null) => {
          if (!el) return null;
          const c = getComputedStyle(el);
          return {
            h: Math.round(el.getBoundingClientRect().height),
            border: [
              c.borderTopWidth,
              c.borderRightWidth,
              c.borderBottomWidth,
              c.borderLeftWidth,
              c.borderTopStyle,
            ].join(" "),
            radius: c.borderTopLeftRadius,
            pad: c.paddingLeft + " " + c.paddingRight,
            bg: c.backgroundColor,
            surface: (() => {
              const t = document.createElement("i");
              t.style.setProperty("background", "var(--surface)");
              document.body.appendChild(t);
              const v = getComputedStyle(t).backgroundColor;
              t.remove();
              return v;
            })(),
          };
        };
        const extra = document.createElement("kbd");
        extra.className = "den-kbd";
        extra.textContent = "⌘J";
        document.body.appendChild(extra);
        return {
          report: look(document.querySelector(".den-top .den-rb kbd")),
          search: look(document.querySelector(".den-search kbd")),
          host: look(extra),
        };
      });
      for (const c of [caps.report, caps.search, caps.host]) {
        expect(c).not.toBeNull();
        expect(c!.border).toBe("1px 1px 2px 1px solid");
        expect(c!.radius).toBe("4px");
        expect(c!.pad).toBe("5px 5px");
        expect(c!.bg).toBe(c!.surface);
      }
      expect(caps.report!.h).toBe(caps.search!.h);
      await p.context().close();
    });

    it('a rail group\'s heading is as tall with its "from" tag as without', async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, "?bare");
      const hs = await p.evaluate(() => {
        const D = (
          window as unknown as {
            DenUI: { shellHtml: (m: unknown) => string };
          }
        ).DenUI;
        const box = document.createElement("div");
        box.innerHTML = D.shellHtml({
          product: { name: "Acme", version: "1.0.0" },
          groups: [
            { id: "a", label: "First" },
            { id: "b", label: "Second", from: "plugin" },
            { id: "c", label: "Third" },
          ],
          nav: ["a", "b", "c"].map((g) => ({
            id: "p" + g,
            label: "Page " + g,
            href: "#" + g,
            group: g,
            icon: "home",
          })),
        });
        document.body.appendChild(box);
        const measure = () =>
          [...box.querySelectorAll(".den-gh")].map((h) => [
            h.querySelector(".den-tagx") ? "tag" : "plain",
            h.getBoundingClientRect().height,
          ]);
        const runs = [measure()];
        for (const css of [
          ".den-gh { font-family: monospace; line-height: 11px; }",
          ".den-gh { font-size: 7px; }",
        ]) {
          const st = document.createElement("style");
          st.textContent = css;
          document.head.appendChild(st);
          runs.push(measure());
          st.remove();
        }
        return runs;
      });
      for (const run of hs) {
        expect(run.map((h) => h[0])).toEqual(["plain", "tag", "plain"]);
        expect(run[1]![1]).toBe(run[2]![1]);
      }
      await p.context().close();
    });

    it("Settings in the rail's foot, then the account entry, then Collapse", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      await expect(
        p.evaluate(() => {
          const rail = document.querySelector(".den-rail")!;
          const box = rail.querySelector(".den-rail-grow")!.nextElementSibling!;
          const foot: string[] = [];
          for (let e = box.firstElementChild; e; e = e.nextElementSibling)
            foot.push(
              (e.getAttribute("data-nav") || e.getAttribute("data-act") || "") +
                ":" +
                e.textContent,
            );
          return {
            foot,
            href: rail
              .querySelector('[data-nav="settings"]')
              ?.getAttribute("href"),
          };
        }),
      ).resolves.toEqual({
        foot: [
          "settings:Settings",
          "account:Ada Lovelace@ada",
          "collapse:Collapse",
        ],
        href: "#settings",
      });
      await p.context().close();
      const q = await open(b, "?bare");
      await expect(
        q.evaluate(() =>
          ['[data-nav="settings"]', ".appearance-btn", "#stale-pill"].map(
            (s) => document.querySelectorAll(s).length,
          ),
        ),
      ).resolves.toEqual([0, 0, 0]);
      await q.context().close();
    });

    it("the account entry's menu: who, where, and Sign out as a form post; Esc and focus back", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, "?acctmenu");
      const btn = p.locator(".den-rail [data-den-account]");
      await expect(btn.evaluate((e) => e.tagName)).resolves.toBe("BUTTON");
      await expect(btn.getAttribute("aria-haspopup")).resolves.toBe("menu");
      await expect(btn.getAttribute("aria-expanded")).resolves.toBe("false");
      await btn.click();
      await expect(btn.getAttribute("aria-expanded")).resolves.toBe("true");
      const menu = p.locator("#den-account-menu");
      await expect(menu.getAttribute("role")).resolves.toBe("menu");
      await expect(
        menu.evaluate((m) =>
          [...m.children].map((c) =>
            c.tagName === "FORM"
              ? `form ${c.getAttribute("method")} ${c.getAttribute("action")}: ${(c as HTMLFormElement).elements.namedItem("csrf") ? "csrf" : "-"} | ${c.textContent}`
              : `${c.className}: ${c.textContent}`,
          ),
        ),
      ).resolves.toEqual([
        "den-ml den-acct: Ada Lovelace@ada",
        "den-hr: ",
        "den-mi: Sessions",
        "form post /out: csrf | Sign out",
      ]);
      await expect(focused(p)).resolves.toBe("#sessions");
      await p.keyboard.press("ArrowDown");
      await expect(
        p.evaluate(() => document.activeElement?.textContent),
      ).resolves.toBe(enText("set.ui.signOut"));
      await p.keyboard.press("Escape");
      await expect(menu.count()).resolves.toBe(0);
      await expect(btn.getAttribute("aria-expanded")).resolves.toBe("false");
      await expect(focused(p)).resolves.toBe("den-account");
      await btn.click();
      await expect(menu.count()).resolves.toBe(1);
      await p.mouse.click(900, 500);
      await expect(menu.count()).resolves.toBe(0);
      posts.length = 0;
      await btn.focus();
      await p.keyboard.press("Enter");
      await p.keyboard.press("End");
      await Promise.all([p.waitForURL(/\/out$/), p.keyboard.press("Enter")]);
      expect(posts).toEqual(["POST csrf=tok-1"]);
      await p.context().close();
    });

    it("a crumb's long menu filters as you type: ↓ and Enter work, Esc clears then closes", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, "?many");
      const ws = p.locator("#den-scope-ws");
      const menu = p.locator("#den-scope-ws-menu");
      const field = menu.locator("input.den-mfilter");
      const shown = () =>
        menu.evaluate((m) =>
          [...m.querySelectorAll<HTMLElement>(".den-mi")]
            .filter((a) => !a.hidden && a.offsetParent !== null)
            .map((a) => a.textContent),
        );
      await ws.click();
      await expect(field.count()).resolves.toBe(1);
      await expect(
        menu.evaluate((m) => m.firstElementChild?.matches("input.den-mfilter")),
      ).resolves.toBe(true);
      await expect(field.getAttribute("type")).resolves.toBe("search");
      await expect(field.getAttribute("aria-label")).resolves.toBe(
        "Filter Project",
      );
      await expect(focused(p)).resolves.toBe("den-scope-ws-menu-filter");
      await expect(
        field.evaluate((e) => {
          const c = getComputedStyle(e);
          return [
            c.borderTopStyle,
            c.borderTopWidth,
            c.paddingTop,
            c.paddingLeft,
          ];
        }),
      ).resolves.toEqual(["solid", "1px", "6px", "8px"]);
      await p.keyboard.type("r");
      await expect(shown()).resolves.toEqual([
        "Garden",
        "Orchard",
        "Forest",
        "River",
        "Harbor",
        "Ridge",
      ]);
      await p.keyboard.type("iv");
      await expect(shown()).resolves.toEqual(["River"]);
      await p.keyboard.press("ArrowDown");
      await expect(focused(p)).resolves.toBe("#river");
      await p.keyboard.press("ArrowUp");
      await expect(focused(p)).resolves.toBe("den-scope-ws-menu-filter");
      await p.keyboard.type("zz");
      await expect(shown()).resolves.toEqual([]);
      await expect(
        menu.locator(".den-mnote:not([hidden])").textContent(),
      ).resolves.toBe("No match");
      await p.keyboard.press("Escape");
      await expect(field.inputValue()).resolves.toBe("");
      await expect(menu.isVisible()).resolves.toBe(true);
      await expect(shown()).resolves.toHaveLength(8);
      await p.keyboard.press("Escape");
      await expect(menu.isVisible()).resolves.toBe(false);
      await expect(focused(p)).resolves.toBe("den-scope-ws");
      await ws.click();
      await p.keyboard.type("orch");
      await p.keyboard.press("Enter");
      await p.waitForFunction(() => location.hash === "#orchard");
      await p.context().close();
    });

    it("the filter: on past 6 entries by default; a number sets the threshold; false turns it off", async () => {
      const b = browsers[engine];
      if (!b) return;
      const count = async (q: string) => {
        const p = await open(b, q);
        const n = await p
          .locator("#den-scope-ws-menu input.den-mfilter")
          .count();
        await p.context().close();
        return n;
      };
      await expect(count("")).resolves.toBe(0);
      await expect(count("?many")).resolves.toBe(1);
      await expect(count("?filter=1")).resolves.toBe(1);
      await expect(count("?many&filter=10")).resolves.toBe(0);
      await expect(count("?many&nofilter")).resolves.toBe(0);
    });

    it("a filtered menu passes axe: the field sits beside the role=menu list, never in it (kit and host menus)", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b, "?many");
      await p.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
      const axeOn = (sel: string) =>
        p.evaluate(async (s) => {
          const axe = (
            window as unknown as {
              axe: {
                run: (
                  el: Element,
                  o: unknown,
                ) => Promise<{ violations: { id: string }[] }>;
              };
            }
          ).axe;
          const r = await axe.run(document.querySelector(s)!, {
            runOnly: {
              type: "tag",
              values: ["wcag2a", "wcag2aa", "best-practice"],
            },
          });
          return r.violations.map((v) => v.id);
        }, sel);
      await p.locator("#den-scope-ws").click();
      await expect(
        p.locator("#den-scope-ws-menu input.den-mfilter").count(),
      ).resolves.toBe(1);
      await expect(axeOn("#den-scope-ws-menu")).resolves.toEqual([]);
      const list = await p
        .locator("#den-scope-ws-menu input.den-mfilter")
        .getAttribute("aria-controls");
      await expect(p.locator(`#${list}`).getAttribute("role")).resolves.toBe(
        "menu",
      );
      await p.keyboard.press("Escape");
      await p.evaluate(() =>
        (window as unknown as { hostMenu: () => void }).hostMenu(),
      );
      await expect(axeOn("#host-menu")).resolves.toEqual([]);
      await p.context().close();
    });

    it("a host's own menu gets the same filter (attachMenuFilter)", async () => {
      const b = browsers[engine];
      if (!b) return;
      const p = await open(b);
      await p.evaluate(() =>
        (window as unknown as { hostMenu: () => void }).hostMenu(),
      );
      const menu = p.locator("#host-menu");
      await expect(focused(p)).resolves.toBe("host-menu-filter");
      await expect(
        menu.locator("input.den-mfilter").getAttribute("aria-label"),
      ).resolves.toBe("Filter Things");
      await p.keyboard.type("eta");
      await expect(
        menu.evaluate((m) =>
          [...m.querySelectorAll<HTMLElement>(".den-mi")]
            .filter((x) => !x.hidden)
            .map((x) => x.textContent),
        ),
      ).resolves.toEqual(["Beta", "Zeta", "Eta"]);
      await p.keyboard.press("Escape");
      await expect(
        menu.locator("input.den-mfilter").inputValue(),
      ).resolves.toBe("");
      await expect(menu.count()).resolves.toBe(1);
      await p.keyboard.press("Escape");
      await expect(menu.count()).resolves.toBe(0);
      await expect(focused(p)).resolves.toBe("host-btn");
      await p.evaluate(() =>
        (window as unknown as { hostMenu: () => void }).hostMenu(),
      );
      await p.keyboard.type("gam");
      await p.keyboard.press("Enter");
      await expect(
        p.evaluate(
          () => (window as unknown as { log: { picks: unknown[] } }).log.picks,
        ),
      ).resolves.toEqual([["closed"], ["host", "Gamma"]]);
      await p.context().close();
    });
  });

  describe(`issue 303 the search's fixed slot (${engine})`, () => {
    const measure = (p: Page) =>
      p.evaluate(() => {
        const r = (sel: string) => {
          const e = document.querySelector(sel);
          if (!e) return null;
          const b = e.getBoundingClientRect();
          return [Math.round(b.x * 10) / 10, Math.round(b.width * 10) / 10];
        };
        const top = document.querySelector<HTMLElement>(".den-top")!;
        const crumbs = [
          ...top.querySelectorAll<HTMLElement>(".den-scope .den-vn"),
        ].filter((e) => e.getClientRects().length);
        const last = crumbs[crumbs.length - 1];
        const longCut = crumbs.some((e) => e.scrollWidth > e.clientWidth + 1);
        const ic = top.querySelector(".den-search-ic")!.getBoundingClientRect();
        const first = top.querySelector(
          ".den-chips > *:not(.den-end), .den-end > *",
        );
        const group = top.querySelector(".den-end");
        const gl = group ? group.getBoundingClientRect().left : -1e9;
        const chipX = [...top.querySelectorAll<HTMLElement>(".den-chips *")]
          .filter(
            (e) =>
              e.getClientRects().length && e.getBoundingClientRect().width > 0,
          )
          .map((e) =>
            e.closest(".den-end")
              ? Math.max(e.getBoundingClientRect().x, gl)
              : e.getBoundingClientRect().x,
          );
        const crumbsLabelOnly = [
          ...top.querySelectorAll<HTMLElement>(".den-scope .den-ib"),
        ]
          .filter((c) => c.getClientRects().length)
          .filter((c) => {
            const k = c.querySelector(":scope > .den-k");
            const v = c.lastElementChild;
            if (!k || !v || v === k) return false;
            return (
              k.getBoundingClientRect().width > 1 &&
              v.getBoundingClientRect().width < 24
            );
          })
          .map((c) => c.id);
        const title = top.querySelector<HTMLElement>(".den-title")!;
        const left = top
          .querySelector("#den-menu-btn")!
          .parentElement!.getBoundingClientRect();
        const gap = parseFloat(getComputedStyle(top).columnGap) || 8;
        return {
          after: left.width ? Math.round((left.right + gap) * 10) / 10 : 0,
          search: r(".den-search"),
          report: r(".den-rb-top"),
          bell: r("#den-bell"),
          version: r("#version-pill"),
          appearance: r("#appearance-btn"),
          overflow: top.scrollWidth > top.clientWidth + 1,
          gap: Math.round(Math.min(...chipX) - ic.right),
          firstChip: !!first,
          lastCrumb: last
            ? {
                shown: last.getBoundingClientRect().width > 0,
                cut: last.scrollWidth > last.clientWidth + 1,
                ellipsis: getComputedStyle(last).textOverflow,
              }
            : null,
          titleCut: title.scrollWidth > title.clientWidth + 1,
          longCut,
          crumbsLabelOnly,
        };
      });

    const placed = (
      m: Awaited<ReturnType<typeof measure>>,
      slot: { x: number; w: number },
    ) => {
      const [x, w] = m.search!;
      const atSlot = Math.abs(x! - slot.x) <= 1;
      const afterNames = Math.abs(x! - m.after) <= 1;
      return (
        (atSlot || afterNames) &&
        x! >= m.after - 1 &&
        w! >= 44 &&
        w! <= slot.w + 1
      );
    };

    it("at 1280 the search is at 464, 240 wide, and gives way only to names that need the room", async () => {
      const b = browsers[engine];
      if (!b) return;
      const got: Record<string, Awaited<ReturnType<typeof measure>>> = {};
      for (const q of [
        "",
        "?long",
        "?chips",
        "?long&chips",
        "?long&longname",
      ]) {
        const p = await open(b, q, 1280);
        got[q || "short"] = await measure(p);
        await p.context().close();
      }
      for (const [k, m] of Object.entries(got)) {
        expect([k, placed(m, searchSlot(1280))]).toEqual([k, true]);
        expect([k, m.appearance]).toEqual([k, got.short!.appearance]);
        if (m.version![1] === got.short!.version![1])
          expect([k, m.bell]).toEqual([k, got.short!.bell]);
        expect([k, m.overflow]).toEqual([k, false]);
        expect(m.gap).toBeGreaterThanOrEqual(12);
      }
      for (const k of ["?long", "?long&chips"])
        expect([k, got[k]!.lastCrumb]).toEqual([
          k,
          { shown: true, cut: false, ellipsis: "ellipsis" },
        ]);
      expect([got["?long"]!.longCut, got.short!.longCut]).toEqual([
        false,
        false,
      ]);
    });

    it("narrower than the left part, the search and the kit's buttons need: the chips never run under the search", async () => {
      const b = browsers[engine];
      if (!b) return;
      for (const w of [1280, 1100, 960, 800])
        for (const q of ["?chips", "?long&chips&longver", "?longver"]) {
          const p = await open(b, q, w);
          const m = await measure(p);
          await p.context().close();
          expect([w, q, m.gap >= 12]).toEqual([w, q, true]);
          expect([w, q, m.overflow]).toEqual([w, q, false]);
        }
    });

    it("a crumb's value outlasts its label: at 1100, 960 and 800 no crumb shows its label with less than its value's floor", async () => {
      const b = browsers[engine];
      if (!b) return;
      for (const w of [1100, 960, 800])
        for (const q of ["?long", "?long&chips&longver"]) {
          const p = await open(b, q, w);
          const m = await measure(p);
          await p.context().close();
          expect([w, q, m.crumbsLabelOnly]).toEqual([w, q, []]);
        }
    });

    it("at 1100, 960 and 800 the search sits at searchSlot's x or right after the names; bell and ◐ keep their place", async () => {
      const b = browsers[engine];
      if (!b) return;
      for (const w of [1100, 960, 800]) {
        const slot = searchSlot(w);
        const got: Record<string, Awaited<ReturnType<typeof measure>>> = {};
        for (const q of [
          "",
          "?chips",
          "?longver",
          "?long&chips&longver",
          "?long",
        ]) {
          const p = await open(b, q, w);
          got[q || "short"] = await measure(p);
          await p.context().close();
        }
        for (const [k, m] of Object.entries(got)) {
          expect([w, k, placed(m, slot)]).toEqual([w, k, true]);
          expect([w, k, m.appearance]).toEqual([w, k, got.short!.appearance]);
          if (m.version![1] === got.short!.version![1])
            expect([w, k, m.bell]).toEqual([w, k, got.short!.bell]);
          const wide = m.version![1]!;
          expect([w, k, wide === 0 || wide >= versionSlotW(w) - 1]).toEqual([
            w,
            k,
            true,
          ]);
          expect([w, k, m.crumbsLabelOnly]).toEqual([w, k, []]);
          expect([w, k, m.overflow]).toEqual([w, k, false]);
          expect([w, k, m.gap >= 12]).toEqual([w, k, true]);
        }
      }
    });

    it("a host chip with no room folds into the counted button and shows whole there", async () => {
      const b = browsers[engine];
      if (!b) return;
      for (const w of [1100, 960, 390]) {
        const p = await open(b, "?long&chips&longver", w);
        expect(await p.isVisible("#host-a")).toBe(false);
        expect(await p.getAttribute("#den-chip-fold", "data-count")).toBe("2");
        await p.click("#den-chip-fold");
        const got = await p.evaluate(() =>
          ["host-a", "host-b"].map((id) => {
            const c = document.getElementById(id)!;
            const r = c.getBoundingClientRect();
            const dot = c.querySelector(".den-dot");
            return {
              id,
              tag: c.tagName,
              whole: c.scrollWidth <= c.clientWidth + 1,
              shown: r.width > 0 && r.right <= window.innerWidth,
              dot: dot ? dot.getBoundingClientRect().width : null,
            };
          }),
        );
        await p.context().close();
        expect([w, got]).toEqual([
          w,
          [
            { id: "host-a", tag: "BUTTON", whole: true, shown: true, dot: 8 },
            { id: "host-b", tag: "A", whole: true, shown: true, dot: null },
          ],
        ]);
      }
    });

    it("at 390 the search sits at the same x, short or long names", async () => {
      const b = browsers[engine];
      if (!b) return;
      const got: Record<string, Awaited<ReturnType<typeof measure>>> = {};
      for (const q of ["", "?long", "?chips", "?long&chips"]) {
        const p = await open(b, q, 390);
        got[q || "short"] = await measure(p);
        await p.context().close();
      }
      for (const [q, like] of [
        ["?long", "short"],
        ["?long&chips", "?chips"],
      ] as const)
        expect([q, got[q]!.search]).toEqual([q, got[like]!.search]);
      for (const q of ["?long", "?chips", "?long&chips"]) {
        expect([q, got[q]!.overflow]).toEqual([q, false]);
        expect(got[q]!.gap).toBeGreaterThanOrEqual(8);
      }
    });
  });

  describe(`issue 303 touch targets (${engine})`, () => {
    const hostTouch = (p: Page) =>
      p.evaluate(() => {
        const main = document.getElementById("den-content")!;
        main.insertAdjacentHTML(
          "beforeend",
          '<p style="padding:40px"><button type="button" class="den-hit" id="hh" style="font-size:12px;padding:2px 4px">x</button> <kbd class="den-kbd" id="hk">⌘J</kbd></p>',
        );
        const b = document.getElementById("hh")!;
        const r = b.getBoundingClientRect();
        const cx = r.x + r.width / 2;
        const cy = r.y + r.height / 2;
        const edges = [
          [cx, cy - 21],
          [cx, cy + 21],
          [cx - 21, cy],
          [cx + 21, cy],
        ].map(
          ([x, y]) => document.elementFromPoint(x!, y!)?.closest("#hh") != null,
        );
        const k = document.getElementById("hk")!;
        return {
          small: r.width < 44 && r.height < 44,
          box: [Math.round(r.width), Math.round(r.height)],
          edges,
          kbd: k.getClientRects().length > 0,
        };
      });

    it("a host's .den-hit takes a 44px tap on touch and none without; a host's .den-kbd hides on touch", async () => {
      const b = browsers[engine];
      if (!b) return;
      const t = await open(b, "", 390, engine === "webkit");
      const onTouch = await hostTouch(t);
      await t.context().close();
      const m = await open(b, "", 390, false);
      const noTouch = await hostTouch(m);
      await m.context().close();
      expect(noTouch.small).toBe(true);
      expect(noTouch.edges).toEqual([false, false, false, false]);
      expect(noTouch.kbd).toBe(true);
      if (engine !== "webkit") return;
      expect(onTouch.box).toEqual(noTouch.box);
      expect(onTouch.edges).toEqual([true, true, true, true]);
      expect(onTouch.kbd).toBe(false);
    });

    it("at 390 on touch: every bar control's hit box is 44×44, no key hint shows, and the bar looks the same", async () => {
      const b = browsers[engine];
      if (!b || engine !== "webkit") return;
      const t = await open(b, "?chips", 390, true);
      const touchOn = await t.evaluate(
        () => matchMedia("(pointer: coarse)").matches,
      );
      expect(touchOn).toBe(true);
      const got = await t.evaluate(() => {
        const top = document.querySelector<HTMLElement>(".den-top")!;
        const controls = [
          ...top.querySelectorAll<HTMLElement>("button, a[href]"),
        ].filter(
          (e) =>
            e.getClientRects().length && e.getBoundingClientRect().width > 0,
        );
        const box44 = (e: HTMLElement) => {
          const r = e.getBoundingClientRect();
          const cx = r.x + r.width / 2;
          const cy = r.y + r.height / 2;
          const hx = Math.max(44, r.width) / 2 - 1;
          const hy = Math.max(44, r.height) / 2 - 1;
          return { cx, cy, hx, hy };
        };
        const inBox = (e: HTMLElement, x: number, y: number) => {
          const { cx, cy, hx, hy } = box44(e);
          return Math.abs(x - cx) <= hx + 1 && Math.abs(y - cy) <= hy + 1;
        };
        const misses: string[] = [];
        for (const c of controls) {
          const { cx, cy, hx, hy } = box44(c);
          for (const [x, y] of [
            [cx, cy - hy],
            [cx, cy + hy],
            [cx - hx, cy],
            [cx + hx, cy],
          ]) {
            const hit = document.elementFromPoint(x, y) as HTMLElement | null;
            const owner =
              hit?.closest<HTMLElement>(".den-top button, .den-top a[href]") ??
              null;
            if (owner === c) continue;
            if (owner && controls.includes(owner) && inBox(owner, x, y))
              continue;
            misses.push(
              `${c.id || c.className} at ${Math.round(x)},${Math.round(y)} hit ${owner?.id || owner?.className || hit?.tagName}`,
            );
          }
        }
        const kbd = [
          ...top.querySelectorAll<HTMLElement>("kbd, .den-kbd"),
        ].filter(
          (e) =>
            e.getClientRects().length && e.getBoundingClientRect().width > 0,
        ).length;
        return { n: controls.length, misses, kbd };
      });
      expect(got.n).toBeGreaterThanOrEqual(5);
      expect(got.misses).toEqual([]);
      expect(got.kbd).toBe(0);
      const touchShot = await t.locator(".den-top").screenshot();
      await t.context().close();
      const m = await open(b, "?chips", 390, false);
      await m.addStyleTag({
        content:
          ".den-top kbd, .den-top .den-kbd { display: none !important; }",
      });
      const mouseShot = await m.locator(".den-top").screenshot();
      await m.context().close();
      expect(touchShot.equals(mouseShot)).toBe(true);
    });

    it("on touch, a crumb menu's ✓ stays at the end of its row's line (issue 898)", async () => {
      const b = browsers[engine];
      if (!b || engine !== "webkit") return;
      for (const [query, width] of [
        ["", 820],
        ["", 1024],
        ["?ja", 820],
        ["?long", 768],
      ] as const) {
        const t = await open(b, query, width, true);
        expect(
          await t.evaluate(() => matchMedia("(pointer: coarse)").matches),
        ).toBe(true);
        await t.click('[data-scope="ws"]');
        await t.waitForSelector('[role="menuitem"][aria-current="true"]');
        const row = await t.$eval(
          '[role="menuitem"][aria-current="true"]',
          (r) => {
            const label = r.firstElementChild!.getBoundingClientRect();
            const box = r.getBoundingClientRect();
            const after = getComputedStyle(r, "::after");
            const cs = getComputedStyle(r);
            return {
              mark: after.content,
              position: after.position,
              transform: after.transform,
              rowH: box.height,
              labelH: label.height,
              padY: parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom),
              labelRight: label.right,
              rowRight: box.right,
            };
          },
        );
        const at = `${query || "plain"} at ${width}`;
        expect([at, row.mark]).toEqual([at, expect.stringMatching(/✓/)]);
        expect([at, row.position, row.transform]).toEqual([
          at,
          "static",
          "none",
        ]);
        expect(row.labelH).toBeLessThan(row.rowH);
        expect(row.labelRight).toBeLessThan(row.rowRight - 8);
        await t.context().close();
      }
    });
  });
}
