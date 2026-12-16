import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { kitAsset, kitPage } from "./helpers/kit-shell.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { enCatalog, enText } from "./helpers/en-catalog.js";

const SHELL = fs.readFileSync(
  path.join(
    process.cwd(),
    "src",
    "ui",
    "server",
    "public",
    "../../../page-frame/ui/shell.js",
  ),
  "utf-8",
);
const COACH_COUNT = fs.readFileSync(
  path.join(process.cwd(), "src", "coach", "ui", "coach-count.js"),
  "utf-8",
);
const EN_CATALOG = `window.denMessages={en:${JSON.stringify(enCatalog())}};`;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 30_000);
afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
  });
});

async function mount(
  page: string,
  settings: unknown = { shell: { pins: [], collapsed: false } },
  opts: { before?: string; after?: string; worth?: string[] } = {},
): Promise<{ p: Page; posts: unknown[]; warnings: string[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 800 },
  });
  const p = await ctx.newPage();
  const posts: unknown[] = [];
  const warnings: string[] = [];
  p.on("console", (m) => {
    if (m.type() === "warning") warnings.push(m.text());
  });
  await p.route("http://den.test/**", async (r) => {
    const url = new URL(r.request().url());
    const kit = kitAsset(url.pathname);
    if (kit) return r.fulfill(kit);
    if (url.pathname === "/page-frame/ui/shell.js")
      return r.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: SHELL,
      });
    if (url.pathname === "/i18n/en.js")
      return r.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: EN_CATALOG,
      });
    if (url.pathname === "/coach/ui/coach-count.js")
      return r.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: COACH_COUNT,
      });
    if (url.pathname === "/api/coach/worth")
      return r.fulfill({
        json: { ok: true, on: true, ranAt: "x", worth: opts.worth ?? [] },
      });
    if (url.pathname === "/api/settings") {
      if (r.request().method() === "POST")
        posts.push(JSON.parse(r.request().postData() ?? "null"));
      return r.fulfill({
        json: {
          features: { verify: true, releases: true },
          ...(settings as object),
        },
      });
    }
    return r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: kitPage(
        `<!doctype html><html><head><style>:root { --mono: monospace; --sans: sans-serif; --display: sans-serif; }</style></head><body>${opts.before ?? ""}<div id="den-shell" data-page="${page}"></div><script src="/i18n/en.js"></script><script src="/page-frame/ui/shell.js"></script><main id="den-content">page${opts.after ?? ""}</main></body></html>`,
      ),
    });
  });
  await p.goto("http://den.test/x");
  await p.waitForSelector(".den-rail .den-ni");
  return { p, posts, warnings };
}

async function postsAtLeast(
  p: Page,
  posts: unknown[],
  n: number,
  ms = 5000,
): Promise<void> {
  const until = Date.now() + ms;
  while (posts.length < n && Date.now() < until) await p.waitForTimeout(25);
}

const rail = (p: Page) =>
  p.evaluate(() =>
    [
      ...document.querySelectorAll(
        ".den-rail > :not(.den-rail-foot), .den-rail > .den-rail-foot > *",
      ),
    ].map((g) =>
      g.classList.contains("den-rail-group")
        ? {
            heading: g.querySelector(".den-gh > span")?.textContent,
            tag: g.querySelector(".den-tagx")?.textContent ?? null,
            items: [...g.querySelectorAll(".den-ni")].map(
              (a) => (a as HTMLElement).dataset.nav,
            ),
          }
        : ((g as HTMLElement).dataset.nav ??
          (g as HTMLElement).dataset.act ??
          g.className),
    ),
  );

describe("the rail", () => {
  it("renders the groups in order, each Den page in its spec group", async () => {
    if (!browser) return;
    const { p } = await mount("tests");
    expect(await rail(p)).toEqual([
      {
        heading: "Develop",
        tag: null,
        items: [
          "local-dev",
          "graph",
          "agents",
          "server-agent",
          "coach",
          "terminal",
          "services",
          "logs",
        ],
      },
      { heading: "Verify", tag: null, items: ["verify", "tests"] },
      { heading: "Ship", tag: null, items: ["environments", "release"] },
      "den-rail-grow",
      "settings",
      "collapse",
    ]);
    expect(
      await p.getAttribute(
        '[role="group"][aria-labelledby="den-gh-verify"]',
        "aria-labelledby",
      ),
    ).toBe("den-gh-verify");
    expect(await p.getAttribute('[data-nav="tests"]', "aria-current")).toBe(
      "page",
    );
    expect(await p.getAttribute('[data-nav="settings"]', "href")).toBe(
      "?settings=general",
    );
    await p.context().close();
  });

  it("shows Pinned first, from the prefs, with dots from the shared rollup", async () => {
    if (!browser) return;
    const { p } = await mount("services", {
      shell: { pins: ["shop", "billing/api"], collapsed: false },
    });
    await p.waitForSelector('[data-pin="billing/api"]');
    const groups = await rail(p);
    expect(groups[0]).toEqual({
      heading: "Pinned",
      tag: null,
      items: ["pin-shop", "pin-billing/api"],
    });
    await p.evaluate(() =>
      (
        window as unknown as { denShell: { setState(s: unknown): void } }
      ).denShell.setState({
        health: { shop: "ok", "billing/api": "down" },
      }),
    );
    expect(
      await p.$$eval(".den-ni[data-pin] .den-dot", (d) =>
        d.map((e) => e.className),
      ),
    ).toEqual(["den-dot", "den-dot bad"]);
    expect(await p.getAttribute('[data-pin="shop"]', "href")).toBe(
      "/services#repo-shop",
    );
    await p.context().close();
  });

  it("adds a distribution's group and page where its order puts them, tagged", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await p.evaluate(() => {
      const sh = (
        window as unknown as {
          denShell: {
            addMessages(l: string, m: Record<string, string>): void;
            registerGroup(g: unknown): void;
            registerNav(n: unknown): void;
          };
        }
      ).denShell;
      sh.addMessages("en", { "g.acme": "Acme", "n.edge": "Edge routes" });
      sh.registerGroup({
        id: "acme",
        label: "g.acme",
        order: 40,
        from: "acme",
      });
      sh.registerNav({
        id: "edge",
        label: "n.edge",
        group: "acme",
        order: 10,
        href: "/p/edge",
      });
      sh.registerNav({
        id: "early",
        label: "Early",
        group: "acme",
        order: 5,
        href: "/p/early",
      });
      sh.registerGroup({ id: "first", label: "First", order: 5 });
      sh.registerNav({
        id: "one",
        label: "One",
        group: "first",
        order: 1,
        href: "/p/one",
      });
    });
    const groups = (await rail(p)) as {
      heading: string;
      tag: string | null;
      items: string[];
    }[];
    expect(groups.slice(0, 5).map((g) => [g.heading, g.tag, g.items])).toEqual([
      ["First", null, ["one"]],
      [
        "Develop",
        null,
        [
          "local-dev",
          "graph",
          "agents",
          "server-agent",
          "coach",
          "terminal",
          "services",
          "logs",
        ],
      ],
      ["Verify", null, ["verify", "tests"]],
      ["Ship", null, ["environments", "release"]],
      ["Acme", "acme", ["early", "edge"]],
    ]);
    await p.context().close();
  });

  it("badges: Services counts down services (bad), Logs open streams", async () => {
    if (!browser) return;
    const { p } = await mount("logs");
    expect(await p.$$(".den-bdg")).toHaveLength(0);
    await p.evaluate(() =>
      (
        window as unknown as { denShell: { setState(s: unknown): void } }
      ).denShell.setState({
        down: 2,
        openLogs: 3,
      }),
    );
    expect(
      await p.$eval('[data-nav="services"] .den-bdg', (e) => [
        e.className,
        e.textContent,
      ]),
    ).toEqual(["den-bdg bad", "2"]);
    expect(await p.getAttribute('[data-nav="services"]', "aria-label")).toBe(
      "Services, 2 down",
    );
    expect(
      await p.$eval('[data-nav="logs"] .den-bdg', (e) => [
        e.className,
        e.textContent,
      ]),
    ).toEqual(["den-bdg", "3"]);
    expect(await p.getAttribute('[data-nav="logs"]', "aria-label")).toBe(
      "Logs, 3 open",
    );
    await p.context().close();
  });

  it("Coach's count is the findings worth doing that this browser has not seen; opening clears it", async () => {
    if (!browser) return;
    const { p } = await mount("logs", undefined, { worth: ["a", "b", "c"] });
    const label = () => p.getAttribute('[data-nav="coach"]', "aria-label");
    await p.waitForFunction(() =>
      /3/.test(
        document
          .querySelector('[data-nav="coach"]')
          ?.getAttribute("aria-label") ?? "",
      ),
    );
    expect(await p.getAttribute('[data-nav="server-agent"]', "href")).toBe(
      "/server-agent",
    );
    expect(await p.getAttribute('[data-nav="coach"]', "href")).toBe(
      "/server-agent?tab=coach",
    );
    await p.evaluate(async () => {
      const m = await import("/coach/ui/coach-count.js");
      m.markCoachSeen(["a", "b", "c"]);
    });
    await p.waitForFunction(
      () =>
        !/\d/.test(
          document
            .querySelector('[data-nav="coach"]')
            ?.getAttribute("aria-label") ?? "x",
        ),
    );
    expect(await label()).not.toMatch(/\d/);
    await p.context().close();
  });

  it("is one tab stop, on the current page; the arrows move it", async () => {
    if (!browser) return;
    const { p } = await mount("environments", {
      shell: { pins: ["shop"], collapsed: false },
    });
    await p.waitForSelector('[data-pin="shop"]');
    const stops = () =>
      p.$$eval('.den-rail [tabindex="0"]', (e) =>
        e.map((x) => (x as HTMLElement).dataset.nav),
      );
    expect(await stops()).toEqual(["environments"]);
    await p.focus("#version-pill").catch(() => {});
    await p.focus(".den-skip");
    for (let i = 0; i < 20; i++) {
      await p.keyboard.press("Tab");
      if (
        await p.evaluate(() => !!document.activeElement?.closest(".den-rail"))
      )
        break;
    }
    expect(
      await p.evaluate(
        () => (document.activeElement as HTMLElement).dataset.nav,
      ),
    ).toBe("environments");
    await p.keyboard.press("ArrowDown");
    expect(await stops()).toEqual(["release"]);
    await p.keyboard.press("Home");
    expect(
      await p.evaluate(
        () => (document.activeElement as HTMLElement).dataset.nav,
      ),
    ).toBe("pin-shop");
    await p.context().close();
  });

  it("collapses to icons, keeps the headings for screen readers, and saves the pref", async () => {
    if (!browser) return;
    const { p, posts } = await mount("services");
    await p.click('[data-act="collapse"]');
    expect(
      await p.evaluate(() =>
        document.body.classList.contains("den-rail-collapsed"),
      ),
    ).toBe(true);
    const gh = await p.$eval("#den-gh-develop", (label) => {
      const e = label.closest(".den-gh") as HTMLElement;
      const cs = getComputedStyle(e);
      return {
        display: cs.display,
        width: e.getBoundingClientRect().width,
        text: e.textContent,
      };
    });
    expect(gh.display).not.toBe("none");
    expect(gh.width).toBeLessThanOrEqual(1);
    expect(gh.text).toBe("Develop");
    expect(
      await p.$eval(".den-rail", (e) => e.getBoundingClientRect().width),
    ).toBeGreaterThanOrEqual(72);
    await postsAtLeast(p, posts, 1);
    expect(posts).toContainEqual({ shell: { collapsed: true } });
    await p.context().close();
  });

  it("pins and unpins: prefs only, with the toast", async () => {
    if (!browser) return;
    const { p, posts } = await mount("services");
    await p.evaluate(() =>
      (
        window as unknown as { denShell: { pin(id: string): void } }
      ).denShell.pin("shop"),
    );
    expect(await p.textContent(".den-toast")).toBe("Pinned shop");
    await p.waitForSelector('[data-pin="shop"]');
    await p.focus('[data-pin="shop"]');
    await p.keyboard.press("Delete");
    expect(await p.$$('[data-pin="shop"]')).toHaveLength(0);
    await postsAtLeast(p, posts, 2);
    expect(posts).toEqual([
      { shell: { pins: [{ item: "shop", project: null }] } },
      { shell: { pins: [] } },
    ]);
    await p.context().close();
  });
});

describe("the top bar's scope", () => {
  it("names the org as the prototype does: brand / ORG name / WORKSPACE / ENV", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    expect(await p.isVisible("#org-crumb")).toBe(false);
    await p.evaluate(() =>
      (
        window as unknown as { denShell: { setOrg: (o: unknown) => void } }
      ).denShell.setOrg({ id: "acme", title: "Acme Corp" }),
    );
    const parts = await p.evaluate(() =>
      [...document.querySelectorAll(".den-top .den-scope > *")]
        .filter(
          (el) =>
            (el as HTMLElement).offsetParent !== null || el.id === "ws-pill",
        )
        .map((el) =>
          el.classList.contains("den-sep")
            ? "/"
            : el.id === "org-crumb"
              ? `${el.querySelector(".den-k")?.textContent}:${el.querySelector(".den-org-name")?.textContent}`
              : el.id || el.className,
        ),
    );
    expect(parts.slice(0, 3)).toEqual(["/", "Company:Acme Corp", "/"]);
    const brand = await p.evaluate(
      () =>
        document.querySelector(".den-top .den-brand")?.previousElementSibling
          ?.id,
    );
    expect(brand).toBe("den-menu-btn");
    expect(await p.getAttribute("#org-crumb", "title")).toBe(
      "Org: Acme Corp (acme)",
    );
    await p.context().close();
  });
});

type Shell = {
  setOrg(o: unknown): boolean;
  setOrgs(
    list: unknown[],
    cur: string,
    onSelect?: (id: string) => void,
  ): boolean;
  setWorkspaces(m: unknown): void;
  syncEnv(): void;
  pin(id: string): void;
  unpin(id: string): void;
  isPinned(id: string): boolean;
  registerGroup(g: unknown): void;
  registerNav(n: unknown): void;
};
const shell = (p: Page, fn: string, ...args: unknown[]) =>
  p.evaluate(
    ({ fn, args }) =>
      (
        (window as unknown as { denShell: Record<string, unknown> }).denShell[
          fn
        ] as (...a: unknown[]) => unknown
      )(...args),
    { fn, args },
  );
async function stubWorkspaces(p: Page, items: unknown[], extra = {}) {
  await p.evaluate(
    ({ items, extra }) => {
      const w = window as unknown as {
        denShell: Shell;
        picked: string[];
        focused: string[];
      };
      w.picked = [];
      w.focused = [];
      w.denShell.setWorkspaces({
        label: "All active",
        title: "View",
        items,
        ...extra,
        onSelect: (v: string, f: string | null) => {
          w.picked.push(v);
          w.focused.push(String(f));
        },
      });
    },
    { items, extra },
  );
}
const visibleScope = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll(".den-top .den-scope > *")]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) =>
        el.classList.contains("den-sep")
          ? "/"
          : `${el.tagName === "BUTTON" ? "button" : "label"}:${el.textContent?.replace(/\s+/g, " ").trim()}`,
      ),
  );
const menuRows = (p: Page) =>
  p.$$eval(".den-pop .den-mi", (rows) =>
    rows.map((r) => ({
      text: r.textContent,
      role: r.getAttribute("role"),
      checked: r.getAttribute("aria-checked"),
    })),
  );
const focusedText = (p: Page) =>
  p.evaluate(() => document.activeElement?.textContent ?? "");

describe("the scope breadcrumb (R4)", () => {
  it("reads / ORG <org> / WORKSPACE <ws> ▾ / ENV <env> ▾, the org static with one org and one workspace", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await shell(p, "setOrg", { id: "acme", title: "Acme Corp" });
    await stubWorkspaces(
      p,
      [{ value: "solo", label: "solo", checked: true, focused: true }],
      { label: "solo" },
    );
    expect(await visibleScope(p)).toEqual([
      "/",
      "label:Company Acme Corp",
      "/",
      "button:Project solo ▾",
      "/",
      "button:Env local ▾",
    ]);
    for (const sel of ["#ws-pill", "#env-btn"]) {
      expect(await p.getAttribute(sel, "aria-haspopup")).toBe("menu");
      expect(await p.getAttribute(sel, "aria-expanded")).toBe("false");
      expect(
        await p.$eval(`${sel} .den-k`, (k) => {
          const cs = getComputedStyle(k);
          return [cs.fontSize, cs.textTransform, cs.letterSpacing];
        }),
      ).toEqual(["11px", "uppercase", "0.66px"]);
      expect(
        await p.$eval(sel, (b) => [
          b.classList.contains("den-ib"),
          getComputedStyle(b).fontSize,
        ]),
      ).toEqual([true, "13px"]);
    }
    expect(await p.$$("#org-crumb[aria-haspopup]")).toHaveLength(0);
    expect(await p.$$("#scope-sel, #scope-wrap, .ws-menu")).toHaveLength(0);
    await p.context().close();
  });

  it("Workspace ▾: All active and the active workspaces, focus marked; no separate CLI-default item", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await stubWorkspaces(
      p,
      [
        {
          value: "all",
          label: "All active (2)",
          checked: false,
          focused: false,
        },
        { value: "ws-a", label: "ws-a", checked: false, focused: true },
        { value: "ws-b", label: "ws-b", checked: true, focused: false },
      ],
      { label: "ws-b", focus: "ws-a" },
    );
    await p.click("#ws-pill");
    expect(await p.getAttribute("#ws-pill", "aria-expanded")).toBe("true");
    const pop = await p.$eval(".den-pop", (e) => {
      const cs = getComputedStyle(e);
      return {
        role: e.getAttribute("role"),
        radius: cs.borderTopLeftRadius,
        label: e.querySelector(".den-ml")?.textContent,
        labelFont: getComputedStyle(e.querySelector(".den-ml")!).fontSize,
      };
    });
    expect(pop).toEqual({
      role: "menu",
      radius: "10px",
      label: "Project",
      labelFont: "11px",
    });
    expect(await menuRows(p)).toEqual([
      { text: "All active (2)", role: "menuitemradio", checked: "false" },
      { text: "ws-a", role: "menuitemradio", checked: "false" },
      { text: "ws-b", role: "menuitemradio", checked: "true" },
      { text: "Manage projects…", role: "menuitem", checked: null },
    ]);
    expect(
      await p.$eval(
        '.den-pop [aria-checked="true"]',
        (e) => getComputedStyle(e, "::after").content,
      ),
    ).toBe('"✓" / ""');
    expect(await focusedText(p)).toBe("ws-b");
    await p.keyboard.press("ArrowDown");
    expect(await focusedText(p)).toBe(enText("ws.manage"));
    await p.keyboard.press("Home");
    expect(await focusedText(p)).toBe("All active (2)");
    await p.keyboard.press("ArrowUp");
    expect(await focusedText(p)).toBe(enText("ws.manage"));
    await p.keyboard.press("Escape");
    expect(await p.$$(".den-pop")).toHaveLength(0);
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("ws-pill");
    expect(await p.getAttribute("#ws-pill", "aria-expanded")).toBe("false");
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("Home");
    await p.keyboard.press("Enter");
    expect(
      await p.evaluate(() => {
        const w = window as unknown as { picked: string[]; focused: string[] };
        return [w.picked, w.focused];
      }),
    ).toEqual([["all"], ["ws-a"]]);
    await p.click("#ws-pill");
    expect(await p.$$(".den-pop")).toHaveLength(1);
    await p.mouse.click(900, 600);
    expect(await p.$$(".den-pop")).toHaveLength(0);
    await p.context().close();
  });

  it("Env ▾ drives #env-sel: same options and value, and its change event", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await p.evaluate(() => {
      const sel = document.getElementById("env-sel") as HTMLSelectElement;
      sel.innerHTML =
        '<option value="local">local</option><option value="beta">beta</option>';
      sel.value = "beta";
      (window as unknown as { denShell: Shell }).denShell.syncEnv();
      (window as unknown as { changes: string[] }).changes = [];
      sel.addEventListener("change", () =>
        (window as unknown as { changes: string[] }).changes.push(sel.value),
      );
    });
    expect(await p.textContent("#env-btn")).toBe("Env beta ▾");
    await p.click("#env-btn");
    expect(await menuRows(p)).toEqual([
      { text: "local", role: "menuitemradio", checked: "false" },
      { text: "beta", role: "menuitemradio", checked: "true" },
    ]);
    await p.click('.den-pop .den-mi:has-text("local")');
    expect(
      await p.evaluate(() => [
        (document.getElementById("env-sel") as HTMLSelectElement).value,
        (window as unknown as { changes: string[] }).changes,
      ]),
    ).toEqual(["local", ["local"]]);
    expect(await p.textContent("#env-btn")).toBe("Env local ▾");
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("env-btn");
    await p.context().close();
  });

  it("Org ▾ opens only with two or more orgs (C4): a stubbed list, den:org on a pick", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await shell(p, "setOrgs", [{ id: "acme", title: "Acme" }], "acme");
    expect(
      await p.evaluate(() => document.getElementById("org-crumb")?.tagName),
    ).toBe("SPAN");
    expect(await p.textContent("#org-crumb")).toBe("Company Acme");
    await p.evaluate(() => {
      const w = window as unknown as { denShell: Shell; orgs: string[] };
      w.orgs = [];
      window.addEventListener("den:org", (e) =>
        w.orgs.push((e as CustomEvent).detail.id),
      );
      w.denShell.setOrgs(
        [
          { id: "acme", title: "Acme", workspaces: 3 },
          { id: "globex", title: "Globex", workspaces: 1 },
        ],
        "acme",
      );
    });
    expect(await p.getAttribute("#org-crumb", "aria-haspopup")).toBe("menu");
    expect(await p.textContent("#org-crumb")).toBe("Company Acme ▾");
    await p.click("#org-crumb");
    expect(await menuRows(p)).toEqual([
      { text: "Acme3 projects", role: "menuitemradio", checked: "true" },
      { text: "Globex1 project", role: "menuitemradio", checked: "false" },
    ]);
    await p.click('.den-pop .den-mi:has-text("Globex")');
    expect(
      await p.evaluate(() => (window as unknown as { orgs: string[] }).orgs),
    ).toEqual(["globex"]);
    expect(await p.textContent("#org-crumb")).toBe("Company Globex ▾");
    await shell(
      p,
      "setOrgs",
      [
        { id: "acme", title: "acme", configured: false },
        { id: "globex", title: "globex", configured: false },
      ],
      "acme",
    );
    expect(await p.textContent("#org-crumb")).toBe("Repo owner acme ▾");
    await p.context().close();
  });

  it("narrow: the names stay; ≤720px gives them their own line, without the env", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await shell(p, "setOrg", { id: "acme", title: "Acme" });
    await stubWorkspaces(p, [], { label: "none" });
    await p.setViewportSize({ width: 800, height: 700 });
    expect(await visibleScope(p)).toEqual([
      "/",
      "label:Company Acme",
      "/",
      "button:Project none ▾",
      "/",
      "button:Env local ▾",
    ]);
    await p.setViewportSize({ width: 700, height: 700 });
    expect(await p.isVisible("#ws-pill")).toBe(true);
    expect((await p.innerText("#org-crumb")).trim()).toBe("Acme");
    const bottom = (sel: string) =>
      p.$eval(sel, (e) => e.getBoundingClientRect().bottom);
    expect(await bottom("#ws-pill")).toBeGreaterThan(
      await bottom("#den-menu-btn + a"),
    );
    await p.context().close();
  });
});

describe("pins (a consumer's dev.17 run)", () => {
  it("any pin change fires den:pins, and every pin toggle repaints from it", async () => {
    if (!browser) return;
    const { p } = await mount(
      "services",
      { shell: { pins: [], collapsed: false } },
      {
        after:
          '<button class="pin-btn" data-pin-toggle="shop-web" aria-pressed="false" aria-label="Pin shop-web">☆</button>',
      },
    );
    await p.evaluate(() => {
      (window as unknown as { seen: string[][] }).seen = [];
      window.addEventListener("den:pins", (e) =>
        (window as unknown as { seen: string[][] }).seen.push(
          (e as CustomEvent).detail.pins,
        ),
      );
    });
    await shell(p, "pin", "shop-web");
    const toggle = () =>
      p.$eval("[data-pin-toggle]", (b) => [
        b.textContent,
        b.getAttribute("aria-pressed"),
        b.getAttribute("aria-label"),
      ]);
    expect(await toggle()).toEqual(["★", "true", "Unpin shop-web"]);
    await p.waitForSelector('[data-pin="shop-web"]');
    await p.focus('[data-pin="shop-web"]');
    await p.keyboard.press("Delete");
    expect(await toggle()).toEqual(["☆", "false", "Pin shop-web"]);
    expect(
      await p.evaluate(() => (window as unknown as { seen: string[][] }).seen),
    ).toEqual([["shop-web"], []]);
    await p.context().close();
  });

  it("Delete moves focus to the next pinned row, else the previous, else the first item", async () => {
    if (!browser) return;
    const { p } = await mount("services", {
      shell: { pins: ["a", "b", "c"], collapsed: false },
    });
    await p.waitForSelector('[data-pin="c"]');
    const active = () =>
      p.evaluate(() => (document.activeElement as HTMLElement).dataset.nav);
    await p.focus('[data-pin="b"]');
    await p.keyboard.press("Delete");
    expect(await active()).toBe("pin-c");
    await p.keyboard.press("Delete");
    expect(await active()).toBe("pin-a");
    await p.keyboard.press("Delete");
    expect(await active()).toBe("local-dev");
    expect(
      await p.$$eval('.den-rail [tabindex="0"]', (e) =>
        e.map((x) => (x as HTMLElement).dataset.nav),
      ),
    ).toEqual(["local-dev"]);
    await p.context().close();
  });

  it("a pinned row is named by its id and its kind; Visit ↗ is its own control (0.4.18: no ×)", async () => {
    if (!browser) return;
    const { p } = await mount("services", {
      shell: { pins: ["shop-web"], collapsed: false },
    });
    await p.waitForSelector('[data-pin="shop-web"]');
    expect(
      await p
        .getByRole("link", { name: "shop-web · Service", exact: true })
        .count(),
    ).toBe(1);
    expect(
      await p.$eval('[data-pin="shop-web"] [data-nav-role="kind"]', (e) =>
        (e as HTMLElement).innerText.trim(),
      ),
    ).toBe("SERVICE");
    expect(
      await p.getAttribute('[data-pin="shop-web"]', "aria-keyshortcuts"),
    ).toBe("Delete");
    expect(await p.getAttribute('[data-pin="shop-web"]', "aria-haspopup")).toBe(
      "dialog",
    );
    expect(await p.$$("[data-unpin], .den-pin-x")).toHaveLength(0);
    expect(await p.$$('[data-visit="shop-web"]')).toHaveLength(0);
    await p.evaluate(() =>
      (
        window as unknown as {
          denShell: { setState(s: unknown): void };
        }
      ).denShell.setState({ pinUrls: { "shop-web": "http://shop.test/" } }),
    );
    expect(
      await p
        .getByRole("link", {
          name: "Visit shop-web (opens a new tab)",
          exact: true,
        })
        .count(),
    ).toBe(1);
    expect(
      await p.$eval('[data-visit="shop-web"]', (x) => [
        x.parentElement?.closest("a") === null,
        x.getAttribute("tabindex"),
        x.getAttribute("title"),
        x.querySelector('[aria-hidden="true"]')?.textContent,
      ]),
    ).toEqual([true, "-1", "http://shop.test/", "↗"]);
    await p.context().close();
  });
});

describe("registration (a consumer's dev.17 run)", () => {
  it("a script before shell.js queues work on window.denShellQueue; den-shell:ready fires", async () => {
    if (!browser) return;
    const { p } = await mount("services", undefined, {
      before:
        "<script>window.ready = 0; addEventListener('den-shell:ready', () => window.ready++);" +
        "(window.denShellQueue = window.denShellQueue || []).push(function (sh) {" +
        "sh.registerGroup({ id: 'acme', label: 'Acme', order: 40, from: 'acme' });" +
        "sh.registerNav({ id: 'edge', label: 'Edge', group: 'acme', order: 1, href: '/p/edge' }); });</script>",
    });
    expect(await p.$$('[data-nav="edge"]')).toHaveLength(1);
    expect(
      await p.evaluate(() => (window as unknown as { ready: number }).ready),
    ).toBe(1);
    await p.evaluate(() =>
      (
        window as unknown as { denShellQueue: { push(f: unknown): void } }
      ).denShellQueue.push((sh: Shell) =>
        sh.registerNav({
          id: "late",
          label: "Late",
          group: "acme",
          href: "/p/late",
        }),
      ),
    );
    expect(await p.$$('[data-nav="late"]')).toHaveLength(1);
    await p.context().close();
  });

  it("a distribution group is named once; its tag is a description", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await shell(p, "registerGroup", {
      id: "globex",
      label: "Globex",
      order: 40,
      from: "globex",
    });
    await shell(p, "registerNav", {
      id: "edge",
      label: "Edge",
      group: "globex",
      href: "/p/edge",
    });
    expect(
      await p.getByRole("group", { name: "Globex", exact: true }).count(),
    ).toBe(1);
    expect(await p.getAttribute(".den-tagx", "aria-hidden")).toBe("true");
    const desc = await p.getAttribute(
      '[aria-labelledby="den-gh-globex"]',
      "aria-describedby",
    );
    expect(await p.textContent(`#${desc}`)).toBe("from globex");
    await p.context().close();
  });

  it("warns on a non-number order and an unknown group, and keeps the page until its group arrives", async () => {
    if (!browser) return;
    const { p, warnings } = await mount("services");
    await shell(p, "registerNav", {
      id: "early",
      label: "Early",
      group: "later",
      order: "5",
      href: "/p/early",
    });
    expect(await p.$$('[data-nav="early"]')).toHaveLength(0);
    await p.waitForTimeout(50);
    await shell(p, "registerGroup", { id: "later", label: "Later", order: 50 });
    expect(await p.$$('[data-nav="early"]')).toHaveLength(1);
    expect(warnings.join("\n")).toMatch(/nav "early": order must be a number/);
    expect(warnings.join("\n")).toMatch(
      /nav "early": group "later" is not registered/,
    );
    await p.context().close();
  });
});

async function axNames(p: Page, role: string): Promise<string[]> {
  const cdp = await p.context().newCDPSession(p);
  const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as {
    nodes: {
      ignored?: boolean;
      role?: { value?: string };
      name?: { value?: string };
    }[];
  };
  await cdp.detach();
  return nodes
    .filter((n) => !n.ignored && n.role?.value === role)
    .map((n) => String(n.name?.value ?? ""));
}

describe("a consumer's dev.18 run (two consumers)", () => {
  it("a page queued before its group warns nothing; a truly unknown group warns a tick after ready", async () => {
    if (!browser) return;
    const { p, warnings } = await mount("services", undefined, {
      before:
        "<script>(window.denShellQueue = window.denShellQueue || []).push(function (sh) {" +
        "sh.registerNav({ id: 'edge', label: 'Edge', group: 'acme', order: 1, href: '/p/edge' }); });" +
        "window.denShellQueue.push(function (sh) {" +
        "sh.registerGroup({ id: 'acme', label: 'Acme', order: 40, from: 'acme' }); });" +
        "window.denShellQueue.push(function (sh) {" +
        "sh.registerNav({ id: 'lost', label: 'Lost', group: 'nowhere', href: '/p/lost' }); });</script>",
    });
    await p.waitForTimeout(100);
    expect(await p.$$('[data-nav="edge"]')).toHaveLength(1);
    const all = warnings.join("\n");
    expect(all).not.toMatch(/group "acme"/);
    expect(all).toMatch(/nav "lost": group "nowhere" is not registered/);
    await p.context().close();
  });

  it("≤720px: the drawer is a modal; focus moves in, the rest is inert, Escape or the scrim closes it", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await p.setViewportSize({ width: 700, height: 700 });
    await p.click("#den-menu-btn");
    expect(await p.getAttribute("#den-menu-btn", "aria-expanded")).toBe("true");
    expect(
      await p.evaluate(() => {
        const box = document.getElementById("den-rail-box")!;
        const rail = document.getElementById("den-rail")!;
        return [
          box.getAttribute("role"),
          box.getAttribute("aria-modal"),
          box.getAttribute("aria-label"),
          rail.tagName,
          rail.getAttribute("role"),
          box.contains(rail),
        ];
      }),
    ).toEqual(["dialog", "true", "Pages", "NAV", null, true]);
    const activeNav = () =>
      p.evaluate(() => (document.activeElement as HTMLElement).dataset?.nav);
    expect(await activeNav()).toBe("services");
    expect(
      await p.evaluate(() => [
        document.querySelector(".den-top")!.hasAttribute("inert"),
        document.getElementById("den-content")!.hasAttribute("inert"),
      ]),
    ).toEqual([true, true]);
    await p.keyboard.press("Tab");
    expect(
      await p.evaluate(() =>
        document.getElementById("den-rail")!.contains(document.activeElement),
      ),
    ).toBe(true);
    await p.keyboard.press("Escape");
    expect(await p.getAttribute("#den-menu-btn", "aria-expanded")).toBe(
      "false",
    );
    expect(await p.evaluate(() => document.activeElement?.id)).toBe(
      "den-menu-btn",
    );
    expect(
      await p.evaluate(() =>
        document.getElementById("den-content")!.hasAttribute("inert"),
      ),
    ).toBe(false);
    await p.click("#den-menu-btn");
    await p.mouse.click(690, 400);
    expect(await p.getAttribute("#den-menu-btn", "aria-expanded")).toBe(
      "false",
    );
    expect(await p.evaluate(() => document.activeElement?.id)).toBe(
      "den-menu-btn",
    );
    await p.context().close();
  });

  it("names: a group by its label, a workspace row 'default, focus', scope buttons without ▾", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await shell(p, "registerGroup", {
      id: "globex",
      label: "Globex",
      order: 40,
      from: "globex",
    });
    await shell(p, "registerNav", {
      id: "edge",
      label: "Edge",
      group: "globex",
      href: "/p/edge",
    });
    await shell(p, "setOrg", { id: "acme", title: "Acme" });
    await stubWorkspaces(p, [
      { value: "all", label: "All active (2)", checked: false },
      { value: "default", label: "default", checked: true, focused: true },
      { value: "ws-b", label: "ws-b", checked: false },
    ]);
    const groups = await axNames(p, "group");
    expect(
      groups.filter((g) => /globex/i.test(g)).map((g) => g.toLowerCase()),
    ).toEqual(["globex"]);
    const buttons = await axNames(p, "button");
    expect(buttons.filter((b) => b.includes("▾"))).toEqual([]);
    await p.click("#ws-pill");
    await p.waitForSelector(".den-pop");
    const items = await axNames(p, "menuitemradio");
    expect(items).toContain("default");
    await p.context().close();
  });

  it("a scope button's aria-controls names its menu only while the menu is open", async () => {
    if (!browser) return;
    const { p } = await mount("services");
    await stubWorkspaces(p, [
      { value: "default", label: "default", checked: true },
    ]);
    expect(await p.getAttribute("#ws-pill", "aria-controls")).toBeNull();
    await p.click("#ws-pill");
    const id = await p.getAttribute("#ws-pill", "aria-controls");
    expect(id).toBeTruthy();
    expect(await p.$$(`#${id}.den-pop`)).toHaveLength(1);
    await p.keyboard.press("Escape");
    expect(await p.getAttribute("#ws-pill", "aria-controls")).toBeNull();
    await p.click("#env-btn");
    expect(await p.getAttribute("#env-btn", "aria-controls")).toBe(
      "den-pop-env",
    );
    await p.keyboard.press("Escape");
    expect(await p.getAttribute("#env-btn", "aria-controls")).toBeNull();
    await p.context().close();
  });
});

describe("Navigation prefs (R21)", () => {
  it("the rail leaves out hidden pages and follows your order within each group", async () => {
    if (!browser) return;
    const { p } = await mount("settings", {
      shell: {
        pins: [],
        collapsed: false,
        hidden: ["verify", "tests"],
        order: ["logs", "local-dev"],
      },
    });
    await p.waitForFunction(
      () => !document.querySelector('.den-rail [data-nav="tests"]'),
    );
    expect(await rail(p)).toEqual([
      {
        heading: "Develop",
        tag: null,
        items: [
          "logs",
          "local-dev",
          "graph",
          "agents",
          "server-agent",
          "coach",
          "terminal",
          "services",
        ],
      },
      { heading: "Ship", tag: null, items: ["environments", "release"] },
      "den-rail-grow",
      "settings",
      "collapse",
    ]);
    expect(await p.getAttribute('[data-nav="settings"]', "aria-current")).toBe(
      "page",
    );
    await p.context().close();
  });

  it("setNavPrefs repaints the rail and saves shell.hidden / shell.order", async () => {
    if (!browser) return;
    const { p, posts } = await mount("services");
    await shell(p, "setNavPrefs", { hidden: ["release"] });
    expect(await p.$$('.den-rail [data-nav="release"]')).toHaveLength(0);
    await shell(p, "setNavPrefs", { hidden: [], order: ["environments"] });
    await shell(p, "setPins", ["shop", "billing/api"]);
    await postsAtLeast(p, posts, 3);
    expect(posts).toEqual(
      expect.arrayContaining([
        { shell: { hidden: ["release"] } },
        { shell: { hidden: [], order: ["environments"] } },
        {
          shell: {
            pins: [
              { item: "shop", project: null },
              { item: "billing/api", project: null },
            ],
          },
        },
      ]),
    );
    expect(await p.$$('.den-rail [data-nav="release"]')).toHaveLength(1);
    await p.context().close();
  });
});
