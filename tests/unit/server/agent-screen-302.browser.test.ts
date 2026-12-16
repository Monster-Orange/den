import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import type { ScriptedPty } from "../sessions/helpers/fake-pty.js";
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
let pty: ScriptedPty;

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
  pty = s.made[s.made.length - 1]!;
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

const phoneScreen = (p: Page) =>
  p.evaluate(() => document.body.hasAttribute("data-phone-agent"));

const rect = (p: Page, sel: string) =>
  p.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const shown =
      r.width > 0 &&
      r.height > 0 &&
      getComputedStyle(el).visibility !== "hidden";
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      shown,
    };
  }, sel);

async function openList(engine: Engine, width: number, touch = true) {
  const ctx = await browsers.get(engine)!.newContext({
    viewport: { width: touch ? width : 1280, height: touch ? HEIGHT : 900 },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p = await ctx.newPage();
  await p.goto(`${s.base}/agents`);
  await p.locator(`#agl [data-id="${sid}"]`).waitFor();
  await p.evaluate(() =>
    (window as unknown as { closeChangelog?: () => void }).closeChangelog?.(),
  );
  return p;
}

const openAgent = async (p: Page, touch = true) => {
  const row = p.locator(`#agl [data-id="${sid}"]`);
  if (touch) await row.tap();
  else await row.click();
  await p.locator(`[data-id="${sid}"] [data-pane-bar]`).waitFor();
};

describe.each(ENGINES.flatMap((e) => WIDTHS.map((w) => [e, w] as const)))(
  "the agent on its own screen: %s at %i",
  (engine, width) => {
    let p: Page;
    beforeAll(async () => {
      if (!browsers.size) return;
      p = await openList(engine, width);
    }, 90_000);
    afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

    it("tapping an agent takes the whole screen: one bar, the agent, the message box", async () => {
      if (!browsers.size) return;
      expect(await phoneScreen(p)).toBe(false);
      await openAgent(p);
      await p.locator(`[data-id="${sid}"] form textarea`).waitFor();
      expect(await phoneScreen(p)).toBe(true);
      for (const sel of [
        "#agl",
        "#den-content > .ph",
        "#aglc",
        "#agr > .agtabs",
        "#den-dock",
      ])
        expect((await rect(p, sel))?.shown ?? false).toBe(false);
      const bar = await rect(p, `[data-id="${sid}"] [data-pane-bar]`);
      expect(bar?.shown).toBe(true);
      expect(bar!.top).toBeLessThan(110);
      const buttons = await p
        .locator(`[data-id="${sid}"] [data-pane-bar] button[data-act]`)
        .evaluateAll((els) =>
          els
            .filter((e) => (e as HTMLElement).offsetParent !== null)
            .map((e) => (e as HTMLElement).dataset.act),
        );
      expect(buttons).toEqual(["back", "more"]);
      const term = await rect(p, `[data-id="${sid}"] [data-term]`);
      const box = await rect(p, `[data-id="${sid}"] form textarea`);
      expect(term!.shown).toBe(true);
      expect(box!.bottom).toBeLessThanOrEqual(HEIGHT);
      expect(box!.top).toBeGreaterThan(term!.top);
      expect(
        await p.evaluate(
          () => document.scrollingElement!.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    });

    it("Back returns to the list where it was", async () => {
      if (!browsers.size) return;
      if (!(await phoneScreen(p))) await openAgent(p);
      await p
        .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="back"]`)
        .tap();
      expect(await phoneScreen(p)).toBe(false);
      expect((await rect(p, "#agl"))?.shown).toBe(true);
      expect(await p.evaluate(() => location.search)).toContain("open=");
      await openAgent(p);
      expect(await phoneScreen(p)).toBe(true);
    });

    it("⋯ holds Stop, which asks first, and the Terminal keys", async () => {
      if (!browsers.size) return;
      if (!(await phoneScreen(p))) await openAgent(p);
      await p
        .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="more"]`)
        .tap();
      await p.locator("[data-menu-key='stop']").tap();
      await p.locator("dialog[open]").waitFor();
      expect(pty.signals).toEqual([]);
      await p.keyboard.press("Escape");
      await p.locator("dialog[open]").waitFor({ state: "detached" });
    });

    it("Terminal keys send Esc and the arrows, and no key takes the focus", async () => {
      if (!browsers.size) return;
      if (!(await phoneScreen(p))) await openAgent(p);
      await p
        .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="more"]`)
        .tap();
      await p.locator("[data-menu-key='keys']").tap();
      const keys = p.locator(`[data-id="${sid}"] [data-key]`);
      expect(await keys.count()).toBe(8);
      for (const k of await keys.all())
        expect((await k.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const from = pty.writes.length;
      const written = () =>
        Buffer.concat(pty.writes.slice(from)).toString("utf8");
      const arrived = new Promise<void>((done) => {
        const write = pty.write.bind(pty);
        pty.write = (d: Buffer) => {
          write(d);
          if (written().length >= 4) done();
        };
      });
      await p.locator(`[data-id="${sid}"] [data-key="esc"]`).tap();
      await p.locator(`[data-id="${sid}"] [data-key="up"]`).tap();
      await arrived;
      expect(written()).toBe("\x1b\x1b[A");
    });

    it("with the keyboard up, the box and the last lines stay in view", async () => {
      if (!browsers.size) return;
      if (!(await phoneScreen(p))) await openAgent(p);
      pty.emit("last-line-marker");
      const up = 508;
      await p.evaluate((h) => {
        const vv = window.visualViewport!;
        Object.defineProperty(vv, "height", { get: () => h });
        vv.dispatchEvent(new Event("resize"));
      }, up);
      await p.locator(`[data-id="${sid}"] form textarea`).focus();
      await p.waitForFunction(() =>
        document.documentElement.hasAttribute("data-kbd-up"),
      );
      const bar = await rect(p, `[data-id="${sid}"] [data-pane-bar]`);
      expect(bar?.shown ?? false).toBe(false);
      const box = await rect(p, `[data-id="${sid}"] form textarea`);
      expect(box!.bottom).toBeLessThanOrEqual(up);
      const term = await rect(p, `[data-id="${sid}"] [data-term]`);
      expect(term!.bottom).toBeLessThanOrEqual(box!.top + 1);
      expect(term!.bottom - term!.top).toBeGreaterThan(60);
      const marker = p
        .locator(`[data-id="${sid}"] [data-term]`)
        .getByText("last-line-marker");
      await marker.waitFor({ state: "visible" });
      const at = await marker.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { y: r.top, height: r.height };
      });
      expect(at.y + at.height).toBeLessThanOrEqual(term!.bottom + 1);
      expect(at.y).toBeGreaterThanOrEqual(term!.top);
    });
  },
);

describe("nothing changes on a desktop", () => {
  it("an open agent keeps the list, the tabs and its Stop button", async () => {
    if (!browsers.size) return;
    const p = await openList("chromium", 1280, false);
    await openAgent(p, false);
    expect(await phoneScreen(p)).toBe(false);
    expect((await rect(p, "#agl"))?.shown).toBe(true);
    expect(
      await p
        .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="stop"]`)
        .count(),
    ).toBe(1);
    expect(
      await p
        .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="back"]`)
        .evaluate((e) => (e as HTMLElement).offsetParent === null),
    ).toBe(true);
    await p.context().close();
  });
});
