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

const ENGINES = ["chromium", "webkit"] as const;
type Engine = (typeof ENGINES)[number];
const WIDTHS = [390, 430] as const;
const HEIGHT = 844;

const browsers = new Map<Engine, Browser>();
let s: AgentsPageServer;
let sid = "";

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const engine of ENGINES)
      browsers.set(engine, await launchBrowser(pw[engine]));
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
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
) {
  const ctx = await browsers.get(engine)!.newContext({
    viewport: { width: touch ? width : 1280, height: touch ? HEIGHT : 900 },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p = await ctx.newPage();
  await p.goto(`${s.base}${path}`);
  if (path === "/agents") await p.locator(`#agl [data-id="${sid}"]`).waitFor();
  else await p.locator("#den-menu-btn").waitFor();
  await p.evaluate(() =>
    (window as unknown as { closeChangelog?: () => void }).closeChangelog?.(),
  );
  return p;
}

const PHONE_MENU = ["search", "report", "appearance", "health"];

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

    it("the first agent starts within 90 px of the top, and nothing scrolls sideways", async () => {
      if (!browsers.size) return;
      const first = await rect(p, "#agl .agr");
      expect(first?.shown).toBe(true);
      expect(first!.top).toBeLessThan(90);
      expect(
        await p.evaluate(
          () => document.scrollingElement!.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    });

    it("every control in the bar is at least 44 px", async () => {
      if (!browsers.size) return;
      for (const sel of [
        "#den-menu-btn",
        "[data-phone-title]",
        "[data-phone-add]",
      ]) {
        const r = await rect(p, sel);
        expect(r!.height).toBeGreaterThanOrEqual(44);
        expect(r!.width).toBeGreaterThanOrEqual(44);
      }
    });

    it("the title names the view, and its menu switches it: need, project, my order, group", async () => {
      if (!browsers.size) return;
      expect(
        await p.locator("[data-phone-title]").getAttribute("data-by"),
      ).toBe("need");
      await p.locator("[data-phone-title]").tap();
      const items = p.locator('[role="menuitemradio"]');
      await items.first().waitFor();
      expect(
        await items.evaluateAll((els) =>
          els.map((e) => (e as HTMLElement).dataset.menuKey),
        ),
      ).toEqual(["need", "project", "mine", "group"]);
      expect(
        await items.evaluateAll((els) =>
          els.map((e) => e.getAttribute("aria-checked")),
        ),
      ).toEqual(["true", "false", "false", "false"]);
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

    it("+ holds Start agent and Bring in; Start agent opens the start dialog", async () => {
      if (!browsers.size) return;
      await p.locator("[data-phone-add]").tap();
      const items = p.locator('[role="menuitem"][data-menu-key]');
      await items.first().waitFor();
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
        const page = document.querySelector(".den-rail .den-ni")!;
        return (
          g.getBoundingClientRect().top < page.getBoundingClientRect().top
        );
      });
      expect(rail).toBe(true);
      for (const k of PHONE_MENU) {
        const r = await rect(p, `[data-phone-item="${k}"]`);
        expect(r!.height).toBeGreaterThanOrEqual(44);
      }
      expect(await shown(p, ".den-rb-drawer")).toBe(false);
      await p.locator('[data-phone-item="health"]').tap();
      await p.locator("#den-status-drawer").waitFor();
      expect(
        await p.evaluate(() =>
          document.body.classList.contains("den-rail-open"),
        ),
      ).toBe(false);
      await p.keyboard.press("Escape");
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
      await p.keyboard.press("Escape");
    });

    it("a problem with Den puts a mark on the menu button, and the menu says so", async () => {
      if (!browsers.size) return;
      expect(await shown(p, "#den-menu-btn [data-health-mark]")).toBe(false);
      await p.evaluate(() =>
        document.getElementById("den-status")!.classList.add("bad"),
      );
      await p.waitForFunction(() =>
        document.querySelector("#den-menu-btn [data-health-mark]"),
      );
      expect(await shown(p, "#den-menu-btn [data-health-mark]")).toBe(true);
      await p.evaluate(() =>
        document.getElementById("den-status")!.classList.remove("bad"),
      );
      await p.waitForFunction(
        () => !document.querySelector("#den-menu-btn [data-health-mark]"),
      );
    });
  },
);

describe.each(ENGINES.map((e) => [e] as const))(
  "the rest stays as it was: %s",
  (engine) => {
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
