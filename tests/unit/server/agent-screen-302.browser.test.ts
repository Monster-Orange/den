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
import { stepsWithin } from "./helpers/named-step.js";
import {
  clickedPaneWire,
  clickKeyOnClosedSocket,
  markPaneWire,
  closePaneSocket,
  paneSocketOpen,
  paneCaughtUp,
  paneWire,
  watchPaneWire,
} from "./helpers/pane-wire.js";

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

const pageLook =
  (p: Page, extra: () => string = () => "") =>
  () =>
    Promise.race([
      Promise.all([
        p.evaluate(() =>
          [
            `phone=${document.body.hasAttribute("data-phone-agent")}`,
            `dialogs=${document.querySelectorAll("dialog[open]").length}`,
            `menu=${document.querySelectorAll("[data-menu-key]").length}`,
            `keys=${document.querySelectorAll("[data-key]").length}`,
            `taps=${[...document.querySelectorAll<HTMLElement>("[data-tap]")].map((b) => `${b.dataset.key}:${b.dataset.tap}`).join(";")}`,
            `active=${document.activeElement?.tagName ?? ""}`,
          ].join(" "),
        ),
        paneWire(p),
      ]).then(([seen, wire]) => `${seen} ${wire} ${extra()}`.trim()),
      new Promise<string>((done) =>
        setTimeout(() => done("the page did not answer"), 2000),
      ),
    ]);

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
  await watchPaneWire(ctx);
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
      expect((await rect(p, "#agr"))?.shown ?? false).toBe(false);
      await openAgent(p);
      await p.locator(`[data-id="${sid}"] form textarea`).waitFor();
      expect(await phoneScreen(p)).toBe(true);
      for (const sel of [
        "#agl",
        "#den-content > .ph",
        "#aglc",
        "#den-shell header",
        "#agr > .agtabs",
        "#den-dock",
      ])
        expect((await rect(p, sel))?.shown ?? false).toBe(false);
      const bar = await rect(p, `[data-id="${sid}"] [data-pane-bar]`);
      expect(bar?.shown).toBe(true);
      expect(bar!.top).toBeLessThan(20);
      const name = await rect(p, `[data-id="${sid}"] [data-pane-bar] > b`);
      const line = await rect(p, `[data-id="${sid}"] [data-pane-bar] .where`);
      expect(line?.shown).toBe(true);
      expect(line!.top).toBeGreaterThanOrEqual(name!.bottom - 1);
      expect(
        await p
          .locator(`[data-id="${sid}"] [data-pane-bar] [data-state-line]`)
          .evaluate((e) => (e as HTMLElement).offsetParent !== null),
      ).toBe(true);
      const said = await p
        .locator(`[data-id="${sid}"] [data-pane-bar] > b`)
        .innerText();
      expect(
        await p
          .locator(`[data-id="${sid}"] form textarea`)
          .getAttribute("placeholder"),
      ).toContain(said);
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

    it("Back returns to the list where it was, scrolled where it was", async () => {
      if (!browsers.size) return;
      if (await phoneScreen(p))
        await p
          .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="back"]`)
          .tap();
      await p.evaluate((id) => {
        const l = document.querySelector<HTMLElement>("#agl")!;
        l.style.maxHeight = "120px";
        l.style.overflow = "auto";
        const pad = document.createElement("div");
        pad.style.height = "1500px";
        l.append(pad);
        const row = l.querySelector(`[data-id="${id}"]`)!;
        l.scrollTop =
          row.getBoundingClientRect().top -
          l.getBoundingClientRect().top +
          l.scrollTop -
          10;
      }, sid);
      const before = await p.evaluate(
        () => document.querySelector<HTMLElement>("#agl")!.scrollTop,
      );
      expect(before).toBeGreaterThan(0);
      await openAgent(p);
      expect(await phoneScreen(p)).toBe(true);
      await p.evaluate(() => {
        const l = document.querySelector<HTMLElement>("#agl")!;
        const d = Object.getOwnPropertyDescriptor(
          Element.prototype,
          "scrollTop",
        )!;
        Object.defineProperty(l, "scrollTop", {
          configurable: true,
          get: () => d.get!.call(l),
          set: (v: number) => {
            (window as unknown as { __put: number }).__put = v;
            d.set!.call(l, v);
          },
        });
      });
      await p
        .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="back"]`)
        .tap();
      expect(await phoneScreen(p)).toBe(false);
      expect((await rect(p, "#agl"))?.shown).toBe(true);
      expect(await p.evaluate(() => location.search)).toContain("open=");
      const back = await p.evaluate(
        () => document.querySelector<HTMLElement>("#agl")!.scrollTop,
      );
      expect(back).toBeGreaterThan(before - 6);
      expect(back).toBeLessThan(before + 6);
      const put = await p.evaluate(
        () => (window as unknown as { __put?: number }).__put,
      );
      expect(put).toBeGreaterThan(before - 6);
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
      const began = pty.writes.length;
      const step = stepsWithin(55_000, {
        look: pageLook(p, () => `writes=${pty.writes.length - began}`),
      });
      if (!(await step("see the phone screen", () => phoneScreen(p))))
        await step("open the agent", () => openAgent(p));
      await step("tap the more button", () =>
        p.locator(`[data-id="${sid}"] [data-pane-bar] [data-act="more"]`).tap(),
      );
      await step("tap the keys menu item", () =>
        p.locator("[data-menu-key='keys']").tap(),
      );
      const keys = p.locator(`[data-id="${sid}"] [data-key]`);
      await step("see the row of keys", () =>
        p.locator(`[data-id="${sid}"] [data-key="esc"]`).waitFor(),
      );
      expect(await step("count the keys", () => keys.count())).toBe(8);
      const tops = new Set<number>();
      for (const k of await step("list the keys", () => keys.all())) {
        const b = (await step("measure a key", () => k.boundingBox()))!;
        expect(b.height).toBeLessThanOrEqual(30);
        tops.add(Math.round(b.y));
      }
      expect(tops.size).toBe(1);
      const edge = await rect(p, `[data-id="${sid}"] [data-key]`);
      expect(edge!.left).toBeLessThanOrEqual(3);
      const fit = () =>
        keys.evaluateAll((els) =>
          els.map((el) => {
            const b = el.getBoundingClientRect();
            const r = document.createRange();
            r.selectNodeContents(el);
            const text = r.getBoundingClientRect().width;
            return {
              inside: b.left >= 1 && b.right <= window.innerWidth - 1,
              room: b.width - text >= 4,
              small: parseFloat(getComputedStyle(el).fontSize) <= 11,
            };
          }),
        );
      for (const w of [width, 375]) {
        await step(`set the viewport to ${w}`, () =>
          p.setViewportSize({ width: w, height: HEIGHT }),
        );
        expect(await step(`measure the keys at ${w}`, fit)).toEqual(
          Array.from({ length: 8 }, () => ({
            inside: true,
            room: true,
            small: true,
          })),
        );
      }
      await step("set the viewport", () =>
        p.setViewportSize({ width, height: HEIGHT }),
      );
      const from = pty.writes.length;
      await step("focus the message box", () =>
        p.locator(`[data-id="${sid}"] form textarea`).focus(),
      );
      const written = () =>
        Buffer.concat(pty.writes.slice(from)).toString("utf8");
      const arrived = new Promise<void>((done) => {
        const write = pty.write.bind(pty);
        pty.write = (d: Buffer) => {
          write(d);
          if (written().length >= 4) done();
        };
      });
      await step("mark the wire", () => markPaneWire(p));
      await step("tap the Esc key", () =>
        p.locator(`[data-id="${sid}"] [data-key="esc"]`).tap(),
      );
      await step("tap the Up key", () =>
        p.locator(`[data-id="${sid}"] [data-key="up"]`).tap(),
      );
      await step("wait for the keys to reach the terminal", () => arrived);
      expect(
        await p.evaluate(
          () => document.activeElement?.matches("form textarea") ?? false,
        ),
      ).toBe(true);
      expect(
        await p
          .locator(`[data-id="${sid}"] [data-term] textarea`)
          .getAttribute("inputmode"),
      ).toBe("none");
      expect(written()).toBe("\x1b\x1b[A");
    });

    it("Send stays beside the box when a line shows under it", async () => {
      if (!browsers.size) return;
      if (!(await phoneScreen(p))) await openAgent(p);
      await p.evaluate((id) => {
        const m = document.querySelector<HTMLElement>(
          `[data-id="${id}"] .agc-msg`,
        )!;
        m.textContent = "x";
      }, sid);
      const box = await rect(p, `[data-id="${sid}"] form textarea`);
      const send = await rect(p, `[data-id="${sid}"] .agc-send`);
      const msg = await rect(p, `[data-id="${sid}"] .agc-msg`);
      expect(send!.top).toBeGreaterThanOrEqual(box!.top - 1);
      expect(send!.bottom).toBeLessThanOrEqual(box!.bottom + 1);
      expect(msg!.top).toBeGreaterThanOrEqual(box!.bottom - 1);
    });

    it("Start agent is small, and the agent screen runs edge to edge with small buttons", async () => {
      if (!browsers.size) return;
      if (await phoneScreen(p)) {
        await p
          .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="back"]`)
          .tap();
      }
      await p.locator(`#agl [data-id="${sid}"]`).waitFor();
      for (const id of ["#ag-start", "#ag-start-more"]) {
        const start = await rect(p, id);
        expect(start!.bottom - start!.top).toBeLessThanOrEqual(32);
      }
      const title = await rect(p, "#ag-h");
      const head = await rect(p, "#ag-start");
      const chevron = await rect(p, "#ag-start-more");
      expect(chevron!.right).toBeGreaterThanOrEqual(width - 26);
      expect(Math.abs(head!.top - title!.top)).toBeLessThanOrEqual(6);
      await openAgent(p);
      const at = (sel: string) => rect(p, `[data-id="${sid}"] ${sel}`);
      const term = await at("[data-term]");
      expect(term!.left).toBeLessThanOrEqual(2);
      expect(term!.right).toBeGreaterThanOrEqual(width - 2);
      const space = await p.evaluate((id) => {
        const px = (el: Element | null, side: string) =>
          parseFloat(getComputedStyle(el!).getPropertyValue(`padding-${side}`));
        const term = document.querySelector(`[data-id="${id}"] [data-term]`);
        const form = document.querySelector(`[data-id="${id}"] form`);
        return {
          termTop: px(term, "top"),
          termBottom: px(term, "bottom"),
          termLeft: px(term, "left"),
          termRight: px(term, "right"),
          formTop: px(form, "top"),
          formBottom: px(form, "bottom"),
        };
      }, sid);
      expect(space.termTop).toBeLessThanOrEqual(2);
      expect(space.termBottom).toBeLessThanOrEqual(2);
      expect(space.termLeft).toBeLessThanOrEqual(2);
      expect(space.termRight).toBeLessThanOrEqual(2);
      expect(space.formTop).toBeLessThanOrEqual(2);
      expect(space.formBottom).toBeLessThanOrEqual(2);
      const back = await at('[data-act="back"]');
      const more = await at('[data-act="more"]');
      expect(back!.left).toBeLessThanOrEqual(4);
      expect(more!.right).toBeGreaterThanOrEqual(width - 4);
      const box = await at("form textarea");
      const send = await at("form button");
      expect(box!.left).toBeLessThanOrEqual(3);
      expect(send!.right).toBeGreaterThanOrEqual(width - 3);
      for (const sel of [
        '[data-act="back"]',
        '[data-act="more"]',
        "form button",
      ]) {
        const r = await at(sel);
        expect(r!.bottom - r!.top).toBeLessThanOrEqual(36);
      }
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
      await p.evaluate(() => {
        document.documentElement.style.minHeight = "2000px";
        window.scrollTo(0, 150);
      });
      const bar = await rect(p, `[data-id="${sid}"] [data-pane-bar]`);
      expect(bar?.shown ?? false).toBe(false);
      const box = await rect(p, `[data-id="${sid}"] form textarea`);
      expect(box!.bottom).toBeLessThanOrEqual(up);
      const term = await rect(p, `[data-id="${sid}"] [data-term]`);
      expect(term!.top).toBeGreaterThanOrEqual(0);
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

describe.each(ENGINES)("a terminal key that goes nowhere: %s", (engine) => {
  const askForKeys = async (p: Page) => {
    await openAgent(p);
    await p
      .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="more"]`)
      .tap();
    await p.locator("[data-menu-key='keys']").tap();
    return p.locator(`[data-id="${sid}"] [data-key]`);
  };

  const escThenUpArriveOnce = async (p: Page) => {
    const from = pty.writes.length;
    const got = () => Buffer.concat(pty.writes.slice(from)).toString("utf8");
    const arrived = new Promise<void>((done) => {
      const write = pty.write.bind(pty);
      pty.write = (d: Buffer) => {
        write(d);
        if (got().length >= 4) done();
      };
    });
    await markPaneWire(p);
    await p.locator(`[data-id="${sid}"] [data-key="esc"]`).tap();
    await p.locator(`[data-id="${sid}"] [data-key="up"]`).tap();
    await arrived;
    expect(got()).toBe("\x1b\x1b[A");
    expect(await paneWire(p)).toMatch(/sends=2 clicks=esc,up$/);
  };

  const holdSocket = async (p: Page, replay: "sent" | "empty" = "sent") => {
    let open = () => {};
    let held = Promise.resolve();
    const hold = () => {
      held = new Promise<void>((done) => (open = done));
    };
    if (replay === "sent") hold();
    await p.routeWebSocket(/\/io(\?|$)/, async (ws) => {
      await held;
      const server = ws.connectToServer();
      if (replay === "empty")
        server.onMessage((m) => {
          if (typeof m === "string") ws.send(m);
        });
    });
    return { open: () => open(), hold };
  };

  it("keys asked for before the terminal has loaded open by themselves, and each tap arrives once", async () => {
    if (!browsers.size) return;
    const p = await openList(engine, 430);
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    try {
      await p.route("**/vendor/xterm.mjs*", async (route) => {
        await held;
        await route.continue();
      });
      const keys = await askForKeys(p);
      expect(await keys.count()).toBe(0);
      release();
      await p.locator(`[data-id="${sid}"] [data-key="esc"]`).waitFor();
      expect(await keys.count()).toBe(8);
      await escThenUpArriveOnce(p);
    } finally {
      release();
      await p.context().close();
    }
  });

  it("keys asked for before the connection is open wait for it", async () => {
    if (!browsers.size) return;
    const p = await openList(engine, 430);
    try {
      const socket = await holdSocket(p);
      await p.reload();
      const keys = await askForKeys(p);
      await p.locator(`[data-id="${sid}"] [data-term] textarea`).waitFor({
        state: "attached",
      });
      expect(await keys.count()).toBe(0);
      socket.open();
      await p.locator(`[data-id="${sid}"] [data-key="esc"]`).waitFor();
      await escThenUpArriveOnce(p);
    } finally {
      await p.context().close();
    }
  });

  it("a second choice before the row appears takes the first one back", async () => {
    if (!browsers.size) return;
    const p = await openList(engine, 430);
    try {
      const socket = await holdSocket(p);
      await p.reload();
      await openAgent(p);
      const keys = p.locator(`[data-id="${sid}"] [data-key]`);
      const more = p.locator(
        `[data-id="${sid}"] [data-pane-bar] [data-act="more"]`,
      );
      const item = p.locator("[data-menu-key='keys']");
      await more.tap();
      const show = await item.innerText();
      await item.tap();
      await more.tap();
      expect(await item.innerText()).not.toBe(show);
      await item.tap();
      await more.tap();
      expect(await item.innerText()).toBe(show);
      await p.keyboard.press("Escape");
      socket.open();
      await paneSocketOpen(p);
      await paneCaughtUp(p, 1);
      expect(await keys.count()).toBe(0);
      await more.tap();
      await item.tap();
      expect(await keys.count()).toBe(8);
    } finally {
      await p.context().close();
    }
  });

  it("an empty first replay still gets its keys, and a reconnect keeps them", async () => {
    if (!browsers.size) return;
    const p = await openList(engine, 430);
    try {
      const socket = await holdSocket(p, "empty");
      await p.reload();
      const keys = await askForKeys(p);
      await p.locator(`[data-id="${sid}"] [data-key="esc"]`).waitFor();
      socket.hold();
      await closePaneSocket(p);
      expect(await keys.count()).toBe(8);
      for (const count of [0, 8]) {
        await p
          .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="more"]`)
          .tap();
        await p.locator("[data-menu-key='keys']").tap();
        expect(await keys.count()).toBe(count);
      }
      socket.open();
      await paneSocketOpen(p);
      expect(await keys.count()).toBe(8);
    } finally {
      await p.context().close();
    }
  });

  it("a failure line tells a key lost on a closed socket from a tap that missed", async () => {
    if (!browsers.size) return;
    const p = await openList(engine, 430);
    try {
      await openAgent(p);
      await p
        .locator(`[data-id="${sid}"] [data-pane-bar] [data-act="more"]`)
        .tap();
      await p.locator("[data-menu-key='keys']").tap();
      const esc = p.locator(`[data-id="${sid}"] [data-key="esc"]`);
      await esc.waitFor();
      await paneSocketOpen(p);
      await markPaneWire(p);
      await esc.tap();
      await clickedPaneWire(p, "esc");
      expect(await paneWire(p)).toMatch(/sock=open .*sends=1 clicks=esc$/);
      expect(
        await clickKeyOnClosedSocket(p, `[data-id="${sid}"] [data-key="esc"]`),
      ).toMatch(/sock=(closing|closed) .*sends=0 clicks=esc$/);
    } finally {
      await p.context().close();
    }
  });
});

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
    expect(
      await p
        .locator(`[data-id="${sid}"] [data-term] textarea`)
        .getAttribute("inputmode"),
    ).toBeNull();
    await p.context().close();
  });
});
