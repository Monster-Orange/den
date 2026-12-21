import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import { buildRow } from "../../../src/ui/server/public/health-fit.js";

const ENGINES = ["chromium", "webkit"] as const;
type Engine = (typeof ENGINES)[number];
const WIDTHS = [390, 430] as const;
const HEIGHT_OF: Record<number, number> = { 390: 664, 430: 739 };

const BAND_MAX_PX = 180;
const browsers = new Map<Engine, Browser>();
let s: AgentsPageServer;
let sid = "";
let seededServer = false;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const engine of ENGINES)
      browsers.set(engine, await launchBrowser(pw[engine]));
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ serverAgent: "never" });
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:scout",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  sid = info.ref.id;
  s.seed({
    id: "scout",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: sid },
    sessionName: "acme-north:scout",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [...browsers.values()], servers: [s] });
});

const rect = (p: Page, sel: string) =>
  p.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const shown =
      r.width > 0 &&
      r.height > 0 &&
      getComputedStyle(el).visibility !== "hidden" &&
      getComputedStyle(el).display !== "none";
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      width: r.width,
      height: r.height,
      shown,
    };
  }, sel);

const shown = async (p: Page, sel: string) =>
  (await rect(p, sel))?.shown ?? false;

async function openPage(
  engine: Engine,
  width: number,
  touch: boolean,
  path = "/agents",
  worth?: string[],
) {
  const ctx = await browsers.get(engine)!.newContext({
    viewport: {
      width: touch ? width : 1280,
      height: touch ? (HEIGHT_OF[width] ?? 664) : 900,
    },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  if (worth)
    await ctx.route("**/api/coach/worth", (r) =>
      r.fulfill({
        json: { ok: true, on: true, ranAt: "x", worth, unseen: [] },
      }),
    );
  const p = await ctx.newPage();
  await p.goto(`${s.base}${path}`);
  if (path === "/agents") await p.locator(`#agl [data-id="${sid}"]`).waitFor();
  else await p.locator("#den-menu-btn").waitFor();
  await p.evaluate(() =>
    (window as unknown as { closeChangelog?: () => void }).closeChangelog?.(),
  );
  return p;
}

async function expectAgentOnFirstScreen(p: Page) {
  const band = await rect(p, '#agl [data-band="this-den"]');
  expect(band?.shown).toBe(true);
  expect(band!.top).toBeLessThan(90);
  expect(band!.height).toBeLessThan(BAND_MAX_PX);
  const agent = await rect(p, `#agl .agr[data-id="${sid}"]`);
  expect(agent?.shown).toBe(true);
  expect(agent!.top - band!.bottom).toBeLessThan(90);
  const dock = await rect(p, ".den-dock");
  expect(dock?.shown).toBe(true);
  expect(agent!.bottom).toBeLessThanOrEqual(dock!.top);
}

const URL_OF = `const U = (n) => performance.getEntriesByType("resource").map((e) => e.name).find((u) => new URL(u).pathname === "/" + n) ?? "/" + n;`;
const PHONE_MENU = ["search", "report", "appearance", "health"];

const healthRow = (bad: number) =>
  buildRow(
    ["a", "b", "c", "d"].map((repo, i) => ({
      repo,
      service: repo,
      ok: i >= bad,
      url: `http://${repo}`,
      ...(i >= bad ? { status: 200, ms: 1 } : { error: "down" }),
    })),
    null,
  );

const paintDown = (p: Page, bad: number) =>
  p.evaluate(`(async () => {
    ${URL_OF}
    const m = await import(U("page-frame/ui/topbar.js"));
    m.paintStatus({ row: ${JSON.stringify(healthRow(bad))} });
    await new Promise((ok) => setTimeout(ok, 0));
    const menu = document.getElementById("den-menu-btn");
    return {
      mark: menu.querySelector("[data-health-mark]")?.textContent ?? null,
      label: menu.getAttribute("aria-label"),
      health: document.querySelector('[data-phone-item="health"] [data-phone-label]')?.textContent ?? null,
    };
  })()`);

const menuKeys = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll("[data-phone-menu] [data-phone-item]")]
      .filter((e) => (e as HTMLElement).offsetParent !== null)
      .map((e) => (e as HTMLElement).dataset.phoneItem),
  );

describe.each(ENGINES.flatMap((e) => WIDTHS.map((w) => [e, w] as const)))(
  "the phone list bar: %s at %i",
  (engine, width) => {
    let p: Page;
    beforeAll(async () => {
      if (!browsers.size) return;
      p = await openPage(engine, width, true);
    }, 90_000);
    afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

    it("one bar: the menu, the title that switches the view, the bell and +; the rest of today's bar and header are gone", async () => {
      if (!browsers.size) return;
      for (const sel of [
        "#den-menu-btn",
        "[data-phone-title]",
        "[data-phone-add]",
        "#den-shell .den-top",
      ])
        expect(await shown(p, sel)).toBe(true);
      for (const sel of [
        "#den-shell .den-brand",
        "#den-search",
        "#den-shell [data-den-report]",
        "#den-user",
        "#den-status",
        "#den-content > .ph",
        "#agl [data-by-switch]",
      ])
        expect(await shown(p, sel)).toBe(false);
      const order = await p.evaluate(() =>
        [
          "#den-menu-btn",
          "[data-phone-title]",
          "#den-shell .den-bell, #den-shell [data-bell]",
          "[data-phone-add]",
        ].map((q) => document.querySelector(q)?.getBoundingClientRect().left),
      );
      expect(order.every((x) => typeof x === "number")).toBe(true);
      expect(order).toEqual([...(order as number[])].sort((a, b) => a! - b!));
    });

    it("never started: This Den is short, the next agent is on the first screen, and nothing scrolls sideways", async () => {
      if (!browsers.size) return;
      await expectAgentOnFirstScreen(p);
      expect(
        await p.evaluate(
          () => document.scrollingElement!.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    });

    it("☰, the bell and + draw 32 px with a 44 px tap area; the title is 44 px tall", async () => {
      if (!browsers.size) return;
      for (const sel of ["#den-menu-btn", "#den-bell", "[data-phone-add]"]) {
        const r = await rect(p, sel);
        expect([r!.width, r!.height]).toEqual([32, 32]);
        const hit = await p.evaluate((sel) => {
          const el = document.querySelector(sel)!;
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          return [
            [-21, -21],
            [21, -21],
            [-21, 21],
            [21, 21],
          ].map(([dx, dy]) => {
            const at = document.elementFromPoint(cx + dx!, cy + dy!);
            return !!at && el.contains(at);
          });
        }, sel);
        expect(hit).toEqual([true, true, true, true]);
      }
      expect(
        (await rect(p, "[data-phone-title]"))!.height,
      ).toBeGreaterThanOrEqual(44);
    });

    it("the title names the view, and its menu switches it: need, project, my order, group", async () => {
      if (!browsers.size) return;
      expect(
        await p.locator("[data-phone-title]").getAttribute("data-by"),
      ).toBe("need");
      await p.locator("[data-phone-title]").tap();
      const items = p.locator('[role="menuitemradio"]');
      await p.waitForFunction(() =>
        document.querySelector(
          '[role="menuitemradio"], [role="menuitem"][data-menu-key]',
        ),
      );
      expect(
        await items.evaluateAll((els) =>
          els.map((e) => (e as HTMLElement).dataset.menuKey),
        ),
      ).toEqual(["need", "project", "mine"]);
      expect(
        await items.evaluateAll((els) =>
          els.map((e) => e.getAttribute("aria-checked")),
        ),
      ).toEqual(["true", "false", "false"]);
      await p.locator('[role="menuitemradio"][data-menu-key="project"]').tap();
      await p.waitForFunction(
        () =>
          document
            .querySelector("[data-phone-title]")
            ?.getAttribute("data-by") === "project",
      );
      expect(
        await p.evaluate(() => localStorage.getItem("den-agents-by")),
      ).toBe("project");
      expect(await p.locator('[role="menuitemradio"]').count()).toBe(0);
      await p.locator("[data-phone-title]").tap();
      await p.locator('[role="menuitemradio"][data-menu-key="need"]').tap();
      await p.waitForFunction(
        () =>
          document
            .querySelector("[data-phone-title]")
            ?.getAttribute("data-by") === "need",
      );
    });

    it("+ holds Start agent and Import; Start agent opens the start dialog", async () => {
      if (!browsers.size) return;
      await p.locator("[data-phone-add]").tap();
      const items = p.locator('[role="menuitem"][data-menu-key]');
      await p.waitForFunction(() =>
        document.querySelector(
          '[role="menuitemradio"], [role="menuitem"][data-menu-key]',
        ),
      );
      expect(
        await items.evaluateAll((els) =>
          els.map((e) => (e as HTMLElement).dataset.menuKey),
        ),
      ).toEqual(["start", "import"]);
      await p.locator('[role="menuitem"][data-menu-key="start"]').tap();
      await p.locator("#ag-dlg[open]").waitFor();
      await p.keyboard.press("Escape");
    });

    it("the menu holds Search, Report a problem, Light or dark and Den's health above the pages", async () => {
      if (!browsers.size) return;
      await p.locator("#den-menu-btn").tap();
      await p.waitForFunction(() =>
        document.body.classList.contains("den-rail-open"),
      );
      expect(await menuKeys(p)).toEqual(PHONE_MENU);
      const rail = await p.evaluate(() => {
        const g = document.querySelector("[data-phone-menu]")!;
        const page = document.querySelector("#den-rail a[href]")!;
        return g.getBoundingClientRect().top < page.getBoundingClientRect().top;
      });
      expect(rail).toBe(true);
      for (const k of PHONE_MENU) {
        const r = await rect(p, `[data-phone-item="${k}"]`);
        expect(r!.height).toBeGreaterThanOrEqual(44);
      }
      expect(
        await p
          .locator(
            "[data-phone-menu] [data-den-drawer-report] [data-den-report]",
          )
          .count(),
      ).toBe(1);
      expect(await p.locator("#den-rail [data-den-report]").count()).toBe(1);
      await p.locator('[data-phone-item="health"]').tap();
      await p.locator("#den-status-drawer").waitFor();
      expect(
        await p.evaluate(() =>
          document.body.classList.contains("den-rail-open"),
        ),
      ).toBe(false);
      await p.keyboard.press("Escape");
    });

    it("the menu entries take the page links' row style, and + has no browser tap colour", async () => {
      if (!browsers.size) return;
      await p.locator("#den-menu-btn").tap();
      await p.waitForFunction(() =>
        document.body.classList.contains("den-rail-open"),
      );
      const look = await p.evaluate(() => {
        const pick = (el: Element) => {
          const c = getComputedStyle(el);
          const svg = getComputedStyle(el.querySelector("svg")!);
          return [
            c.paddingLeft,
            c.paddingRight,
            c.columnGap,
            c.color,
            c.fontWeight,
            c.fontSize,
            svg.width,
            svg.height,
            svg.strokeWidth,
          ];
        };
        return {
          item: pick(document.querySelector('[data-phone-item="search"]')!),
          link: pick(document.querySelector("#den-rail a[href]")!),
          tap: getComputedStyle(
            document.querySelector("[data-phone-add]")!,
          ).getPropertyValue("-webkit-tap-highlight-color"),
          label: document
            .querySelector("[data-phone-add]")!
            .getAttribute("aria-label"),
        };
      });
      expect(look.item).toEqual(look.link);
      expect(look.tap).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
      expect(look.label).toBe(
        await p.evaluate(() =>
          (
            window as unknown as {
              denShell: { t: (k: string, v?: unknown) => string };
            }
          ).denShell.t("ag.bar.addLabel"),
        ),
      );
      await p.keyboard.press("Escape");
    });

    it("the drawer's top rows line up with the page links, and the drawer scrolls to its last link", async () => {
      if (!browsers.size) return;
      await p.locator("#den-menu-btn").tap();
      await p.waitForFunction(() =>
        document.body.classList.contains("den-rail-open"),
      );
      const x = await p.evaluate(() => {
        const left = (el: Element) =>
          Math.round(el.getBoundingClientRect().left);
        const icon = (el: Element) => left(el.querySelector("svg")!);
        const item = document.querySelector('[data-phone-item="search"]')!;
        const link = document.querySelector("#den-rail a[href]")!;
        return {
          item: [left(item), icon(item)],
          link: [left(link), icon(link)],
        };
      });
      expect(x.item).toEqual(x.link);
      const last = await p.evaluate(() => {
        const nav = document.getElementById("den-rail")!;
        nav.scrollTop = nav.scrollHeight;
        const links = [
          ...nav.querySelectorAll('[data-nav-role="rail-group"] a[href]'),
        ];
        const end = links[links.length - 1]!.getBoundingClientRect();
        const at = document.elementFromPoint(
          end.left + end.width / 2,
          end.top + end.height / 2,
        );
        return !!at && links[links.length - 1]!.contains(at);
      });
      await p.keyboard.press("Escape");
      expect(last).toBe(true);
    });

    it("Search from the menu asks for the search, as the search box does", async () => {
      if (!browsers.size) return;
      await p.evaluate(() => {
        (window as unknown as { __search: number }).__search = 0;
        document.addEventListener("den-ui:search", () => {
          (window as unknown as { __search: number }).__search++;
        });
      });
      await p.locator("#den-menu-btn").tap();
      await p.locator('[data-phone-item="search"]').tap();
      await p.waitForFunction(
        () => (window as unknown as { __search: number }).__search === 1,
      );
      expect(
        await p.evaluate(
          () => (window as unknown as { __search: number }).__search,
        ),
      ).toBe(1);
      await p.keyboard.press("Escape");
    });

    it("a problem with Den puts a ! on the menu button, renames it, and the drawer counts the problems", async () => {
      if (!browsers.size) return;
      const tr = (k: string, v?: Record<string, unknown>) =>
        p.evaluate(
          ([k, v]) =>
            (
              window as unknown as {
                denShell: { t: (k: string, v?: unknown) => string };
              }
            ).denShell.t(k as string, v as never),
          [k, v] as const,
        );
      const menu = () => p.locator("#den-menu-btn");
      const before = await menu().getAttribute("aria-label");
      expect(await shown(p, "#den-menu-btn [data-health-mark]")).toBe(false);
      expect(await paintDown(p, 1)).toEqual({
        mark: "!",
        label: await tr("phm.menuBad"),
        health: await tr("phm.healthBadOne", { n: 1 }),
      });
      expect(await paintDown(p, 3)).toEqual({
        mark: "!",
        label: await tr("phm.menuBad"),
        health: await tr("phm.healthBadMany", { n: 3 }),
      });
      expect(await paintDown(p, 0)).toEqual({
        mark: null,
        label: before,
        health: await tr("phm.health"),
      });
    });

    it("the bar is 56 px tall and the subtitle counts what needs you, then names the view", async () => {
      if (!browsers.size) return;
      expect((await rect(p, "#den-shell .den-phone-bar"))!.height).toBe(56);
      const sub = (n: number) =>
        p.evaluate<{ got: string; want: string }>(`${URL_OF}
import(U("phone-bar.js")).then((m) => {
          m.setPhoneNeeds(${n});
          const t = window.denShell.t;
          return {
            got: document.querySelector("[data-phone-title] span").textContent,
            want: (${n} === 0 ? "" : t(${n} === 1 ? "ag.sub.needsOne" : "ag.sub.needs", { n: ${n} }) + " · ") + t("ag.bar.by.need") + " ▾",
          };
        })`);
      for (const n of [0, 1, 2]) {
        const r = await sub(n);
        expect(r.got).toBe(r.want);
      }
    });

    it("Group is offered only when groups can be read", async () => {
      if (!browsers.size) return;
      const keys = async (state: unknown, by: string) => {
        await p.evaluate(`${URL_OF}
Promise.all([import(U("agents-core.js")), import(U("phone-bar.js"))]).then(([core, bar]) => {
          core.st.groupsRead = ${JSON.stringify(state)};
          core.st.by = ${JSON.stringify(by)};
          bar.paintPhoneBar();
        })`);
        await p.locator("[data-phone-title]").tap();
        const items = p.locator('[role="menuitemradio"]');
        await p.waitForFunction(() =>
          document.querySelector(
            '[role="menuitemradio"], [role="menuitem"][data-menu-key]',
          ),
        );
        const out = {
          keys: await items.evaluateAll((els) =>
            els.map((e) => (e as HTMLElement).dataset.menuKey),
          ),
          shown: await p.locator("[data-phone-title]").getAttribute("data-by"),
        };
        await p.keyboard.press("Escape");
        return out;
      };
      expect(await keys({ state: "unreachable" }, "group")).toEqual({
        keys: ["need", "project", "mine"],
        shown: "need",
      });
      expect(await keys({ state: "ok", groups: [] }, "group")).toEqual({
        keys: ["need", "project", "mine", "group"],
        shown: "group",
      });
      await p.evaluate(`${URL_OF}
Promise.all([import(U("agents-core.js")), import(U("phone-bar.js"))]).then(([core, bar]) => {
        core.st.by = "need";
        core.st.groupsRead = { state: "unreachable" };
        bar.paintPhoneBar();
      })`);
    });

    it("Import in the + menu opens the bring-in dialog", async () => {
      if (!browsers.size) return;
      await p.locator("[data-phone-add]").tap();
      await p.locator('[role="menuitem"][data-menu-key="import"]').tap();
      await p.locator("#ag-dlg[open]").waitFor();
      expect(await shown(p, "#ag-conv-f")).toBe(true);
      await p.keyboard.press("Escape");
    });
  },
);

describe.each(ENGINES.map((e) => [e] as const))(
  "the rest stays as it was: %s",
  (engine) => {
    it("a narrow desktop window (no touch) keeps today's bar, and the drawer has no phone entries", async () => {
      if (!browsers.size) return;
      const ctx = await browsers.get(engine)!.newContext({
        viewport: { width: 400, height: 700 },
        hasTouch: false,
      });
      try {
        await signIn(ctx, s.stateDir, s.base);
        await seeWhatsNew(ctx, s.base);
        const p = await ctx.newPage();
        await p.goto(`${s.base}/agents`);
        await p.locator("#den-menu-btn").waitFor();
        expect(await p.locator("[data-phone-title]").count()).toBe(0);
        expect(
          await p.evaluate(() => document.body.hasAttribute("data-phone-bar")),
        ).toBe(false);
        expect(await shown(p, '[data-phone-item="search"]')).toBe(false);
      } finally {
        await ctx.close();
      }
    });

    it("the new words are in en, es and ja, and es and ja are translated", async () => {
      if (!browsers.size) return;
      const ctx = await browsers.get(engine)!.newContext();
      try {
        await signIn(ctx, s.stateDir, s.base);
        const keys = [
          "phm.menu",
          "phm.menuBad",
          "phm.healthBadOne",
          "phm.healthBadMany",
          "ag.bar.addLabel",
          "ag.bar.start",
          "ag.sub.needsOne",
        ];
        const val = async (l: string, k: string) => {
          const r = await ctx.request.get(`${s.base}/i18n/${l}.js`);
          const m = new RegExp(
            `"${k.replace(/\./g, "\\.")}":\\s*"([^"]*)"`,
          ).exec(await r.text());
          return m?.[1] ?? null;
        };
        for (const k of keys) {
          const en = await val("en", k);
          expect(en).toBeTruthy();
          for (const l of ["es", "ja"]) {
            const v = await val(l, k);
            expect(v).toBeTruthy();
            expect(v).not.toBe(en);
          }
        }
      } finally {
        await ctx.close();
      }
    });

    it("on a desktop the Agents page keeps today's bar and header", async () => {
      if (!browsers.size) return;
      const p = await openPage(engine, 1280, false);
      try {
        for (const sel of [
          "#den-shell .den-brand",
          "#den-content > .ph",
          "#ag-start",
          "#agl [data-by-switch]",
        ])
          expect(await shown(p, sel)).toBe(true);
        for (const sel of ["[data-phone-title]", "[data-phone-add]"])
          expect(await shown(p, sel)).toBe(false);
      } finally {
        await closeBrowserSuite({ contexts: [p.context()] });
      }
    });

    it("widened past 480 px with the drawer open, the phone entries and the ! go, and they come back once each", async () => {
      if (!browsers.size) return;
      const p = await openPage(engine, 390, true);
      const open = () =>
        p.waitForFunction(() =>
          document.body.classList.contains("den-rail-open"),
        );
      const count = (sel: string) => p.locator(sel).count();
      const report = "#den-shell .den-rail [data-den-report]";
      try {
        const before = await p
          .locator("#den-menu-btn")
          .getAttribute("aria-label");
        await p.locator("#den-menu-btn").tap();
        await open();
        expect(await menuKeys(p)).toEqual(PHONE_MENU);
        await p.setViewportSize({ width: 600, height: 390 });
        await p.waitForFunction(
          () => !document.querySelector("[data-phone-menu]"),
        );
        expect(await count("[data-phone-item]")).toBe(0);
        expect(
          await count(
            ".den-rail-foot [data-den-drawer-report] [data-den-report]",
          ),
        ).toBe(1);
        expect(await count(report)).toBe(1);
        expect(await paintDown(p, 2)).toEqual({
          mark: null,
          label: before,
          health: null,
        });
        await p.setViewportSize({ width: 390, height: 664 });
        await p.waitForSelector("[data-phone-menu]", { state: "attached" });
        expect((await paintDown(p, 2)) as object).toMatchObject({ mark: "!" });
        expect(await count("[data-phone-menu]")).toBe(1);
        expect(await count("#den-menu-btn [data-health-mark]")).toBe(1);
        expect(await menuKeys(p)).toEqual(PHONE_MENU);
        expect(await count(report)).toBe(1);
      } finally {
        await closeBrowserSuite({ contexts: [p.context()] });
      }
    });

    it("on another page on a phone the top bar is today's, and the menu has the same four entries", async () => {
      if (!browsers.size) return;
      const p = await openPage(engine, 390, true, "/terminals");
      try {
        expect(await shown(p, "#den-search")).toBe(true);
        expect(await shown(p, "[data-phone-title]")).toBe(false);
        await p.locator("#den-menu-btn").tap();
        await p.waitForFunction(() =>
          document.body.classList.contains("den-rail-open"),
        );
        expect(await menuKeys(p)).toEqual(PHONE_MENU);
      } finally {
        await closeBrowserSuite({ contexts: [p.context()] });
      }
    });
  },
);

describe.each(ENGINES.flatMap((e) => WIDTHS.map((w) => [e, w] as const)))(
  "the phone list bar with the Den agent running: %s at %i",
  (engine, width) => {
    beforeAll(async () => {
      if (!browsers.size || seededServer) return;
      seededServer = true;
      const host = await connectHost(sessionPaths(s.stateDir).socket);
      const info = await host.start({
        name: "acme-den-server:server",
        cwd: s.tmp,
        argv: ["sh"],
        env: {},
        cols: 80,
        rows: 24,
      });
      host.close();
      s.seed({
        id: "server",
        persona: "server",
        runtime: "den-claude",
        workspace: "den-server",
        session: { backend: "den-pty", id: info.ref.id },
        sessionName: "acme-den-server:server",
      });
    }, 90_000);

    it("with the Coach line: This Den is short, the next agent is on the first screen", async () => {
      if (!browsers.size) return;
      const p = await openPage(engine, width, true, "/agents", ["a", "b"]);
      try {
        await p.locator("#agl [data-coach-line]").waitFor();
        await expectAgentOnFirstScreen(p);
      } finally {
        await closeBrowserSuite({ contexts: [p.context()] });
      }
    });
  },
);
