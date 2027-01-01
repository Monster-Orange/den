import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signIn, signInPage } from "./helpers/signed-in.js";
import { agentsSource } from "./helpers/agents-source.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

let s: AgentsPageServer | null = null;
let host: HostClient | null = null;
let browser: Browser | null = null;
let sid = "";
let latest = "";
const errors: string[] = [];

function panes(n: number): void {
  fs.writeFileSync(
    path.join(s!.tmp, "dist", "config", "local", "user.yml"),
    [
      "panes:",
      "  reconnect_seconds: 0.2",
      "  reconnect_max_seconds: 0.5",
      `  reconnect_max_failures: ${n}`,
      "  reconnect_window_seconds: 60",
      "  connect_timeout_seconds: 2",
      "",
    ].join("\n"),
  );
}

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine = (
      ["firefox", "webkit"].includes(process.env.DEN_RECONNECT_BROWSER ?? "")
        ? process.env.DEN_RECONNECT_BROWSER
        : "chromium"
    ) as "chromium" | "firefox" | "webkit";
    browser = await launchBrowser(pw[engine]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  host = await connectHost(sessionPaths(s.stateDir).socket);
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
  const info = await host.start({
    name: "acme-north:shell",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  sid = info.ref.id;
  s.made.at(-1)!.emit("shell ready\r\n$ ");
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [host, s],
  });
});

const skip = () => !browser;
const pty = () => s!.made.at(-1)!;
const PANE = () => `.pane[data-id="${sid}"]`;

async function page(width = 1280, deaf = false): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 860 },
    hasTouch: width < 600,
    isMobile: width < 600,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
    const w = window as unknown as { __hidden: boolean };
    w.__hidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => w.__hidden,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (w.__hidden ? "hidden" : "visible"),
    });
  }, latest);
  if (deaf)
    await ctx.addInitScript(() =>
      window.addEventListener("den:server", (e) =>
        e.stopImmediatePropagation(),
      ),
    );
  await signIn(ctx, s!.stateDir, s!.base);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${s!.base}/agents?open=${sid}&layout=tabs`);
  await p
    .waitForSelector("#agl:not([aria-busy]) [data-id]", {
      state: width < 600 ? "attached" : "visible",
      timeout: 20_000,
    })
    .catch(async (e) => {
      throw new Error(
        `${e.message}\nERR: ${errors.join(" | ")}\nPAGE: ${(await p.textContent("main").catch(() => ""))?.slice(0, 600)}\nLOG: ${s!.log().slice(-800)}`,
      );
    });
  await live(p, "ready");
  return p;
}

async function live(p: Page, text: string, timeout = 20_000): Promise<void> {
  await p.waitForFunction(
    ([sel, t]) =>
      [...document.querySelectorAll(`[data-term="screen"], ${sel} [data-term]`)]
        .map((e) => (e as HTMLElement).innerText)
        .join("")
        .includes(t),
    [PANE(), text] as const,
    { timeout },
  );
}

const bar = (p: Page) =>
  p.$eval(PANE(), (el) => ({
    text: el.querySelector(".bar2")?.textContent ?? "",
    button: !!el.querySelector('.bar2 [data-act="reconnect"]'),
  }));

async function typesThrough(p: Page, what: string): Promise<void> {
  const from = pty().writes.length;
  await p.click(`${PANE()} .term`);
  await p.keyboard.type(what);
  const end = Date.now() + 10_000;
  while (
    !Buffer.concat(pty().writes.slice(from)).toString("latin1").includes(what)
  ) {
    if (Date.now() > end) throw new Error(`"${what}" never reached the PTY`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const hide = (p: Page, h: boolean) =>
  p.evaluate((v) => {
    (window as unknown as { __hidden: boolean }).__hidden = v;
    document.dispatchEvent(new Event("visibilitychange"));
  }, h);

describe("0.4.46: a pane reconnects on its own", () => {
  it("the web server restarts: the pane is live again with no click, the screen once", async () => {
    if (skip()) return;
    panes(1000);
    const p = await page();
    await s!.webDown();
    pty().emit("while away\r\n");
    await s!.webUp();
    await live(p, "while away");
    await typesThrough(p, "back");
    expect((await bar(p)).button).toBe(false);
    const rows = await p.$eval(
      `${PANE()} .xterm-rows`,
      (e) => e.textContent ?? "",
    );
    expect(rows.split("shell ready").length - 1).toBe(1);
    await p.context().close();
  }, 120_000);

  it("a server that stays down trips the cap; back up, Reconnect brings it live", async () => {
    if (skip()) return;
    panes(3);
    const p = await page(1280, true);
    await s!.webDown();
    try {
      await p.waitForFunction(
        (sel) =>
          /Couldn't reconnect: 3 tries in 1 minutes/.test(
            document.querySelector(`${sel} .bar2`)?.textContent ?? "",
          ),
        PANE(),
        { timeout: 20_000 },
      );
      expect((await bar(p)).button).toBe(true);
    } finally {
      await s!.webUp();
    }
    await new Promise((r) => setTimeout(r, 1500));
    expect((await bar(p)).button).toBe(true);
    await p.click(`${PANE()} [data-act="reconnect"]`);
    pty().emit("after reconnect\r\n");
    await live(p, "after reconnect");
    await typesThrough(p, "again");
    expect(await bar(p)).toMatchObject({ button: false });
    expect((await bar(p)).text).not.toMatch(/Couldn't reconnect/);
    await p.context().close();
  }, 120_000);

  it("a tablet's background tab: hidden, dropped, shown again: live with no click and nothing on the way", async () => {
    if (skip()) return;
    panes(2);
    const p = await page();
    await p.evaluate((sel) => {
      const w = window as unknown as { __said: string[] };
      w.__said = [];
      const b = document.querySelector(`${sel} .bar2`)!;
      new MutationObserver(() => w.__said.push(b.textContent ?? "")).observe(
        b,
        { subtree: true, childList: true, characterData: true },
      );
    }, PANE());
    await hide(p, true);
    await s!.webDown();
    await new Promise((r) => setTimeout(r, 2000));
    await s!.webUp();
    pty().emit("while hidden\r\n");
    await hide(p, false);
    await live(p, "while hidden");
    await typesThrough(p, "shown");
    const said = await p.evaluate(
      () => (window as unknown as { __said: string[] }).__said,
    );
    expect(said.join("\n")).not.toMatch(/Reconnecting|Couldn't reconnect/);
    expect((await bar(p)).button).toBe(false);
    await p.context().close();
  }, 120_000);

  it("both pages open their terminal through the one pane module", () => {
    const src = (f: string) =>
      fs.readFileSync(
        path.join(process.cwd(), "src", "ui", "server", "public", f),
        "utf-8",
      );
    for (const code of [agentsSource(), src("server-agent-page.js")]) {
      expect(code).toMatch(
        /import \{[^}]*\btermPane\b[^}]*\} from "\/term-pane\.js"/,
      );
      expect(code).not.toContain("new WebSocket(");
    }
  });

  it.each([1280, 390])(
    "issue 3620: a pane that gave up connects by itself once Den answers again (%ipx)",
    async (width) => {
      if (skip()) return;
      panes(3);
      s!.seed({
        id: "scout",
        persona: "builder",
        runtime: "den-claude",
        workspace: "north",
        session: { backend: "den-pty", id: sid },
        sessionName: "acme-north:shell",
      });
      const p = await page(width);
      const focused = () =>
        p.evaluate(() => document.activeElement?.tagName ?? "");
      await s!.webDown();
      try {
        await p
          .locator(`${PANE()} [data-act="reconnect"]`)
          .waitFor({ state: "attached", timeout: 20_000 });
        await p.waitForFunction(
          () => document.body.classList.contains("den-server-down"),
          undefined,
          { timeout: 30_000 },
        );
      } finally {
        await s!.webUp();
      }
      const before = await focused();
      pty().emit(`back at ${width}\r\n`);
      await live(p, `back at ${width}`, 45_000);
      expect((await bar(p)).button).toBe(false);
      expect(await focused()).toBe(before);
      await p.context().close();
    },
    120_000,
  );

  it("issue 3620: keys typed on a phone while Den is away reach the terminal when it returns", async () => {
    if (skip()) return;
    panes(1000);
    s!.seed({
      id: "scout",
      persona: "builder",
      runtime: "den-claude",
      workspace: "north",
      session: { backend: "den-pty", id: sid },
      sessionName: "acme-north:shell",
    });
    const p = await page(390);
    const rule = "─".repeat(40);
    pty().emit(
      `\x1b[2J\x1b[H${rule}\r\n❯ \r\n${rule}\r\n  ? for shortcuts\x1b[2;3H`,
    );
    await p.click(`${PANE()} [data-term]`);
    await s!.webDown();
    const from = pty().writes.length;
    try {
      await p
        .locator(`${PANE()} [data-agread="lost"]`)
        .waitFor({ state: "visible", timeout: 20_000 });
      await p.keyboard.type("held-words");
    } finally {
      await s!.webUp();
    }
    await until("the held keys to reach the terminal", async () =>
      Buffer.concat(pty().writes.slice(from))
        .toString("latin1")
        .includes("held-words"),
    );
    await p.context().close();
  }, 120_000);

  it("no page errors", () => {
    expect(errors).toEqual([]);
  });
});

describe("0.4.46: the __DEN_TITLE__ agent's page reconnects on its own too", () => {
  let f: AgentsPageServer | null = null;
  beforeAll(async () => {
    if (browser) f = await startAgentsPageServer({ fresh: true });
  }, 60_000);
  afterAll(async () => {
    await closeBrowserSuite({
      servers: [f],
    });
  });

  it("the web server restarts: its terminal is live again with no click", async () => {
    if (skip()) return;
    fs.writeFileSync(
      path.join(f!.tmp, "dist", "config", "local", "user.yml"),
      "panes:\n  reconnect_seconds: 0.2\n  reconnect_max_seconds: 0.5\n  reconnect_max_failures: 1000\n",
    );
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 860 },
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await signInPage(p, f!.stateDir, f!.base, "/");
    await p.waitForSelector(".sa-term .xterm", { timeout: 20_000 });
    await p.waitForSelector('[data-term="screen"]');
    expect(
      await p.$eval(
        '[data-term="screen"]',
        (e) => getComputedStyle(e).touchAction,
      ),
    ).toBe("pinch-zoom");
    const agent = () => f!.made[0]!;
    agent().emit("agent ready\r\n");
    const shows = (text: string) =>
      p.waitForFunction(
        (t) =>
          (
            document.querySelector(".sa-term .xterm-rows")?.textContent ?? ""
          ).includes(t),
        text,
        { timeout: 20_000 },
      );
    await shows("agent ready");
    await f!.webDown();
    agent().emit("while away\r\n");
    for (let dial = 0; dial < 12; dial++)
      await p.waitForEvent("websocket", {
        predicate: (w) => w.url().includes("/io"),
        timeout: 15_000,
      });
    await f!.webUp();
    await shows("while away");
    const from = agent().writes.length;
    await p.click(".sa-term .xterm");
    await p.keyboard.type("hello");
    const end = Date.now() + 10_000;
    while (
      !Buffer.concat(agent().writes.slice(from))
        .toString("latin1")
        .includes("hello")
    ) {
      if (Date.now() > end) throw new Error("typing never reached the agent");
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(await p.locator(".sa-recon button").count()).toBe(0);
    await ctx.close();
  }, 120_000);
});
