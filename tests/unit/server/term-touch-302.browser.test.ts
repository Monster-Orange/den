import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, CDPSession, Page } from "playwright";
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

const ESC = String.fromCharCode(27);
const ENGINES = ["chromium", "webkit"] as const;
type Engine = (typeof ENGINES)[number];
const WIDTHS = [390, 430] as const;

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
  pty = s.made.at(-1)!;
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
  await closeBrowserSuite({
    browsers: [...browsers.values()],
    servers: [s],
  });
});

type Point = { x: number; y: number };
type Kind = "touchstart" | "touchmove" | "touchend" | "touchcancel";

interface Phone {
  p: Page;
  touch(kind: Kind, fingers: Point[]): Promise<void>;
}

const frames = (p: Page, n: number) =>
  p.evaluate(
    (n) =>
      new Promise<void>((done) => {
        const tick = (left: number) =>
          left ? requestAnimationFrame(() => tick(left - 1)) : done();
        tick(n);
      }),
    n,
  );

const frame = (p: Page) =>
  p.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

function cdpTouch(cdp: CDPSession): Phone["touch"] {
  const types = {
    touchstart: "touchStart",
    touchmove: "touchMove",
    touchend: "touchEnd",
    touchcancel: "touchCancel",
  } as const;
  return async (kind, fingers) => {
    await cdp.send("Input.dispatchTouchEvent", {
      type: types[kind],
      touchPoints: kind === "touchend" || kind === "touchcancel" ? [] : fingers,
    });
  };
}

function scriptTouch(p: Page): Phone["touch"] {
  return async (kind, fingers) => {
    await p.evaluate(
      ([kind, fingers]) => {
        const w = window as unknown as { touched?: Element };
        const [at] = fingers as Point[];
        if (kind === "touchstart")
          w.touched = document.elementFromPoint(at!.x, at!.y)!;
        const list = (fingers as Point[]).map((f, identifier) => ({
          identifier,
          clientX: f.x,
          clientY: f.y,
        }));
        const e = new Event(kind as string, {
          bubbles: true,
          cancelable: true,
        });
        const up = kind === "touchend" || kind === "touchcancel";
        Object.defineProperty(e, "touches", { value: up ? [] : list });
        Object.defineProperty(e, "changedTouches", { value: list });
        w.touched!.dispatchEvent(e);
      },
      [kind, fingers] as const,
    );
  };
}

async function openPhone(engine: Engine, width: number): Promise<Phone> {
  const ctx = await browsers.get(engine)!.newContext({
    viewport: { width, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    const w = window as unknown as { opened: string[] };
    w.opened = [];
    document.addEventListener(
      "click",
      (e) => {
        const a = (e.target as Element).closest?.('a[target="_blank"]');
        if (!a) return;
        w.opened.push((a as HTMLAnchorElement).href);
        e.preventDefault();
      },
      true,
    );
  });
  await p.goto(`${s.base}/agents?open=${sid}&layout=tabs`);
  await p.locator(`[data-term="screen"]`).waitFor();
  await p.locator(`[data-id="${sid}"][data-pty-cols]`).waitFor();
  await p.evaluate(() =>
    (window as unknown as { closeChangelog?: () => void }).closeChangelog?.(),
  );
  const touch =
    engine === "chromium"
      ? cdpTouch(await ctx.newCDPSession(p))
      : scriptTouch(p);
  return { p, touch };
}

const firstLine = (p: Page) =>
  p.evaluate(() => {
    const m = /L(\d{5})/.exec(
      document.querySelector<HTMLElement>('[data-term="screen"]')!.innerText,
    );
    return m ? Number(m[1]) : -1;
  });

const watchLine = (p: Page) =>
  p.evaluate(() => {
    const w = window as unknown as { __at: number; __now: () => number };
    const line = () => {
      const m = /L(\d{5})/.exec(
        document.querySelector<HTMLElement>('[data-term="screen"]')!.innerText,
      );
      return m ? Number(m[1]) : -1;
    };
    w.__now = line;
    w.__at = 0;
    document.addEventListener("touchend", () => (w.__at = line()), {
      capture: true,
      once: true,
    });
  });

const shows = (p: Page, mark: string) =>
  p.waitForFunction(
    (m) =>
      document
        .querySelector<HTMLElement>('[data-term="screen"]')
        ?.innerText.includes(m),
    mark,
  );

const line = (n: number) => `L${String(n).padStart(5, "0")}\r\n`;
const lines = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => line(from + i)).join("");

let round = 0;
async function screen(phone: Phone, text: string) {
  const mark = `M${++round}END`;
  pty.emit(`\x1bc${text}${mark}`);
  await shows(phone.p, mark);
  await frame(phone.p);
}

async function box(p: Page) {
  const el = p.locator(`[data-term="screen"]`);
  await el.scrollIntoViewIfNeeded();
  return (await el.boundingBox())!;
}

async function drag(
  phone: Phone,
  dy: number,
  {
    dx = 0,
    steps = 8,
    hold = 150,
    from,
  }: { dx?: number; steps?: number; hold?: number; from?: Point } = {},
) {
  const b = await box(phone.p);
  const start = from ?? {
    x: b.x + b.width / 2,
    y: b.y + b.height / 2 - dy / 2,
  };
  await phone.touch("touchstart", [start]);
  let at = start;
  const sent: Promise<void>[] = [];
  for (let i = 1; i <= steps; i++) {
    at = { x: start.x + (dx * i) / steps, y: start.y + (dy * i) / steps };
    sent.push(phone.touch("touchmove", [at]));
  }
  if (hold) {
    await Promise.all(sent);
    await frames(phone.p, Math.round(hold / 16));
    sent.length = 0;
  }
  sent.push(phone.touch("touchend", [at]));
  await Promise.all(sent);
  await frame(phone.p);
}

const pageAt = (p: Page) =>
  p.evaluate(() =>
    JSON.stringify(
      [document.scrollingElement!, ...document.querySelectorAll("*")]
        .filter((e) => !e.closest('[data-term="screen"]'))
        .map((e) => e.scrollTop),
    ),
  );

const sentSince = (from: number) =>
  Buffer.concat(pty.writes.slice(from)).toString("utf8");

async function sentSomething(from: number) {
  for (let i = 0; i < 40 && !sentSince(from); i++)
    await new Promise((r) => setTimeout(r, 50));
  expect(sentSince(from)).not.toBe("");
}

describe.each(ENGINES.flatMap((e) => WIDTHS.map((w) => [e, w] as const)))(
  "a finger scrolls an agent: %s at %i",
  (engine, width) => {
    let phone: Phone;
    beforeAll(async () => {
      if (!browsers.size) return;
      phone = await openPhone(engine, width);
    }, 90_000);
    afterAll(() => closeBrowserSuite({ contexts: [phone?.p.context()] }));

    it("a drag down reads back, the page stays put and nothing is sent", async () => {
      if (!browsers.size) return;
      await screen(phone, lines(1, 300));
      await box(phone.p);
      const bottom = await firstLine(phone.p);
      const page = await pageAt(phone.p);
      const from = pty.writes.length;
      await drag(phone, 150);
      const back = await firstLine(phone.p);
      expect(back).toBeLessThan(bottom - 4);
      expect(back).toBeGreaterThan(bottom - 20);
      expect(await pageAt(phone.p)).toBe(page);
      expect(sentSince(from)).toBe("");
    });

    it("a flick keeps going after the finger lifts, and a touch stops it", async () => {
      if (!browsers.size) return;
      await screen(phone, lines(1, 2000));
      await watchLine(phone.p);
      await drag(phone, 200, { steps: 4, hold: 0 });
      await frames(phone.p, 19);
      const { atLift, now } = await phone.p.evaluate(() => {
        const w = window as unknown as { __at: number; __now: () => number };
        return { atLift: w.__at, now: w.__now() };
      });
      expect(atLift).toBeGreaterThan(0);
      expect(now).toBeLessThan(atLift);
      const b = await box(phone.p);
      const mid = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      await phone.touch("touchstart", [mid]);
      await frame(phone.p);
      const stopped = await firstLine(phone.p);
      await frames(phone.p, 12);
      expect(await firstLine(phone.p)).toBe(stopped);
      await phone.touch("touchend", [mid]);
    });

    it("the place stays while the agent writes, and at the bottom it follows again", async () => {
      if (!browsers.size) return;
      await screen(phone, lines(1, 5500));
      await drag(phone, 150);
      const place = await firstLine(phone.p);
      pty.emit(lines(5501, 5700));
      await frames(phone.p, 25);
      expect(await firstLine(phone.p)).toBe(place);
      const atBottom = () =>
        phone.p.evaluate(() =>
          document
            .querySelector<HTMLElement>('[data-term="screen"]')!
            .innerText.includes("L05700"),
        );
      for (let i = 0; i < 60 && !(await atBottom()); i++)
        await drag(phone, -250, { steps: 4, hold: 0 });
      expect(await atBottom()).toBe(true);
      await frames(phone.p, 38);
      pty.emit(`${lines(5701, 5750)}NEWEST`);
      await shows(phone.p, "NEWEST");
    });

    it("a tap on a link sends nothing to a program that asked for the mouse", async () => {
      if (!browsers.size) return;
      await screen(phone, "https://example.com/b\r\n");
      pty.emit("\x1b[?1000h\x1b[?1006h");
      await frame(phone.p);
      const link = phone.p
        .locator('[data-term="screen"]')
        .getByText("example.com");
      await link.waitFor();
      const r = await link.boundingBox();
      await box(phone.p);
      const from = pty.writes.length;
      await phone.p.touchscreen.tap(r!.x + 40, r!.y + r!.height / 2);
      await frames(phone.p, 25);
      expect(sentSince(from)).toBe("");
    });

    it("wheel reports carry the cell under the finger and stop when the program turns the mouse off", async () => {
      if (!browsers.size) return;
      await screen(phone, "\x1b[?1049h\x1b[?1000h\x1b[?1006h");
      const b = await box(phone.p);
      const { cols, rows } = await phone.p.evaluate(() => {
        const pane = document.querySelector<HTMLElement>(
          ".pane[data-pty-cols]",
        )!;
        return {
          cols: Number(pane.dataset.ptyCols),
          rows: Number(pane.dataset.ptyRows),
        };
      });
      const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      const from = pty.writes.length;
      await phone.touch("touchstart", [at]);
      await phone.touch("touchmove", [{ x: at.x, y: at.y + 80 }]);
      await sentSomething(from);
      const [, col, row] = /<64;(\d+);(\d+)M/.exec(sentSince(from))!;
      expect(Math.abs(Number(col) - cols / 2)).toBeLessThan(4);
      expect(Number(row)).toBeGreaterThan(rows / 2);
      pty.emit("\x1b[?1000lOFF");
      await shows(phone.p, "OFF");
      const off = pty.writes.length;
      await phone.touch("touchmove", [{ x: at.x, y: at.y + 160 }]);
      await phone.touch("touchend", [{ x: at.x, y: at.y + 160 }]);
      await frames(phone.p, 12);
      expect(sentSince(off)).toBe("");
    });

    it("a full-screen program that asked for the mouse gets wheel reports only", async () => {
      if (!browsers.size) return;
      await screen(phone, "\x1b[?1049h\x1b[?1000h\x1b[?1006h");
      const from = pty.writes.length;
      await drag(phone, 160);
      await sentSomething(from);
      await frames(phone.p, 19);
      const up = sentSince(from);
      expect(up).toMatch(new RegExp(`^(${ESC}\\[<64;\\d+;\\d+M)+$`));
      const next = pty.writes.length;
      await drag(phone, -160);
      await sentSomething(next);
      expect(sentSince(next)).toMatch(
        new RegExp(`^(${ESC}\\[<65;\\d+;\\d+M)+$`),
      );
    });

    it.each([
      ["no mouse events", "\x1b[?1049h"],
      ["only presses (x10)", "\x1b[?1049h\x1b[?9h"],
      ["application cursor keys", "\x1b[?1049h\x1b[?1h"],
    ])(
      "a full-screen program with %s is sent nothing",
      async (_name, modes) => {
        if (!browsers.size) return;
        await screen(phone, modes);
        const from = pty.writes.length;
        await drag(phone, 160);
        await drag(phone, -160, { steps: 4, hold: 0 });
        await frames(phone.p, 12);
        expect(sentSince(from)).toBe("");
      },
    );

    it("a sideways drag, a second finger and a cancelled touch move nothing", async () => {
      if (!browsers.size) return;
      await screen(phone, lines(1, 300));
      const b = await box(phone.p);
      const bottom = await firstLine(phone.p);
      const from = pty.writes.length;
      await drag(phone, 40, { dx: 160 });
      expect(await firstLine(phone.p)).toBe(bottom);
      const a = { x: b.x + 60, y: b.y + 60 };
      const c = { x: b.x + 200, y: b.y + 60 };
      await phone.touch("touchstart", [a]);
      await phone.touch("touchstart", [a, c]);
      await phone.touch("touchmove", [
        { x: a.x, y: a.y + 100 },
        { x: c.x, y: c.y + 100 },
      ]);
      await phone.touch("touchend", [a, c]);
      await frame(phone.p);
      expect(await firstLine(phone.p)).toBe(bottom);
      await phone.touch("touchstart", [a]);
      await phone.touch("touchcancel", [a]);
      await drag(phone, 150);
      expect(await firstLine(phone.p)).toBeLessThan(bottom);
      expect(sentSince(from)).toBe("");
    });

    describe("a screen of links, so a finger is on a link wherever the content has moved to", () => {
      const opened = () =>
        phone.p.evaluate(
          () => (window as unknown as { opened: string[] }).opened.length,
        );
      const onLinks = async (count = 300) => {
        await screen(
          phone,
          Array.from(
            { length: count },
            (_, i) =>
              `https://example.com/x${String(i + 1).padStart(5, "0")}\r\n`,
          ).join(""),
        );
        await phone.p.evaluate(() => {
          (window as unknown as { opened: string[] }).opened = [];
        });
        const b = await box(phone.p);
        return { x: b.x + 60, y: b.y + b.height / 2 };
      };

      it("a drag that starts on a link opens nothing", async () => {
        if (!browsers.size) return;
        const at = await onLinks();
        await drag(phone, 120, { from: at, steps: 8, hold: 0 });
        await drag(phone, -120, { from: at, steps: 8, hold: 0 });
        await frames(phone.p, 40);
        expect(await opened()).toBe(0);
      });

      it("a tap with a small wobble of the finger still opens the link", async () => {
        if (!browsers.size) return;
        const at = await onLinks();
        const wobble = { x: at.x + 3, y: at.y + 3 };
        await phone.touch("touchstart", [at]);
        await phone.touch("touchmove", [wobble]);
        await phone.touch("touchend", [wobble]);
        await frames(phone.p, 10);
        expect(await opened()).toBe(1);
      });

      it("a long press on a link opens nothing", async () => {
        if (!browsers.size) return;
        const at = await onLinks();
        await phone.touch("touchstart", [at]);
        await frames(phone.p, 45);
        await phone.touch("touchend", [at]);
        await frames(phone.p, 10);
        expect(await opened()).toBe(0);
      });

      it("the tap that stops a flick opens nothing, the next tap does", async () => {
        if (!browsers.size) return;
        const at = await onLinks(4900);
        const scrolled = () =>
          phone.p.evaluate(() => {
            const m = /x(\d{5})/.exec(
              document.querySelector<HTMLElement>('[data-term="screen"]')!
                .innerText,
            );
            return m ? Number(m[1]) : -1;
          });
        const tops: number[] = [];
        let flying = false;
        for (let i = 0; i < 5 && !flying; i++) {
          await drag(phone, 200, { from: at, steps: 4, hold: 0 });
          const before = await scrolled();
          await frames(phone.p, 2);
          const after = await scrolled();
          tops.push(before, after);
          flying = after !== before;
        }
        await phone.touch("touchstart", [at]);
        await phone.touch("touchend", [at]);
        await frames(phone.p, 10);
        const first = await opened();
        await phone.touch("touchstart", [at]);
        await phone.touch("touchend", [at]);
        await frames(phone.p, 10);
        const landed = await scrolled();
        const state = { flying, tops, landed, first, second: await opened() };
        expect(landed).toBeGreaterThan(1);
        expect(state).toEqual({ ...state, flying: true, first: 0, second: 1 });
      });
    });

    it("a tap on a link opens it, a mouse click does not, a tap focuses the terminal", async () => {
      if (!browsers.size) return;
      await screen(
        phone,
        `${lines(1, 100)}https://example.com/a-page\r\n${lines(101, 108)}`,
      );
      await box(phone.p);
      const at = async () => {
        const r = await phone.p
          .locator('[data-term="screen"]')
          .getByText("example.com")
          .boundingBox();
        return { x: r!.x + 60, y: r!.y + r!.height / 2 };
      };
      const opened = () =>
        phone.p.evaluate(
          () => (window as unknown as { opened: string[] }).opened.length,
        );
      await phone.p.evaluate(() => {
        (window as unknown as { opened: string[] }).opened = [];
      });
      const link = await at();
      await phone.p.touchscreen.tap(link.x, link.y);
      await phone.p.waitForFunction(
        () => (window as unknown as { opened: string[] }).opened.length > 0,
        null,
        { timeout: 3000 },
      );
      expect(await opened()).toBe(1);
      await phone.p.mouse.click(link.x, link.y);
      await frames(phone.p, 31);
      expect(await opened()).toBe(1);
      expect(
        await phone.p.evaluate(
          () => !!document.activeElement?.closest('[data-term="screen"]'),
        ),
      ).toBe(true);
    });

    it("a wheel report sent for a finger does not count as the person typing", async () => {
      if (!browsers.size) return;
      await screen(phone, "\x1b[?1049h\x1b[?1000h\x1b[?1006h");
      await phone.p.evaluate(
        "import('/agents-term.js').then((m) => { window.termMod = m; })",
      );
      await phone.p.evaluate(() => {
        type Mod = { personTyped(p: { inputAt: number }): boolean };
        const w = window as unknown as { typing: boolean[]; termMod: Mod };
        w.typing = [];
        document
          .querySelector('[data-term="screen"]')!
          .addEventListener(
            "wheel",
            () =>
              w.typing.push(
                w.termMod.personTyped({ inputAt: performance.now() }),
              ),
            true,
          );
      });
      await drag(phone, 160, { steps: 4, hold: 0 });
      const during = await phone.p.evaluate(
        () => (window as unknown as { typing: boolean[] }).typing,
      );
      expect(during.length).toBeGreaterThan(0);
      expect(during.every((t) => t === false)).toBe(true);
      expect(
        await phone.p.evaluate(() =>
          (
            window as unknown as {
              termMod: { personTyped(p: { inputAt: number }): boolean };
            }
          ).termMod.personTyped({ inputAt: performance.now() }),
        ),
      ).toBe(true);
    });
  },
);
