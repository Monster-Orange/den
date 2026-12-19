import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { signIn } from "./helpers/signed-in.js";
import type { ScriptedPty } from "../sessions/helpers/fake-pty.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer;
let sid = "";
let pty: ScriptedPty;
let latest = "";
const errors: string[] = [];
const PLANNER = "/agents?project=north&agent=planner";

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine = (
      ["firefox", "webkit"].includes(process.env.DEN_HELPERS_BROWSER ?? "")
        ? process.env.DEN_HELPERS_BROWSER
        : "chromium"
    ) as "chromium" | "firefox" | "webkit";
    browser = await launchBrowser(pw[engine]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:planner",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  sid = info.ref.id;
  pty = s.made.at(-1)!;
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
  s.seed({
    id: "planner",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: sid },
    sessionName: "acme-north:planner",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

function ask(): void {
  const st = new NotificationStore(s.stateDir);
  const have = st.list().filter((n) => n.kind === "waiting" && !n.read);
  for (const [agent, ws] of [
    ["planner", "north"],
    ["reviewer", "south"],
  ] as const) {
    if (have.some((n) => n.subject === `agent:${agent}`)) continue;
    st.add({
      kind: "waiting",
      subject: `agent:${agent}`,
      scope: `workspace/${ws}`,
      text: `${agent} needs your permission`,
      link: `/agents?project=${ws}&agent=${agent}`,
      source: "hub",
    });
  }
}
async function open(width: number, path = "/services"): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 860 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch (noStorage) {
      void noStorage;
    }
    const w = window as unknown as Record<string, unknown>;
    const Real = window.WebSocket;
    window.WebSocket = class extends Real {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        ((w.__socks ??= []) as WebSocket[]).push(this);
        this.addEventListener("message", (e) => {
          if (typeof e.data !== "string" || !e.data.includes('"caught-up"'))
            return;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              w.__caughtUp = Number(w.__caughtUp ?? 0) + 1;
            }),
          );
        });
      }
    };
  }, latest);
  await signIn(ctx, s.stateDir, s.base);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${width}: ${e.message}`));
  ask();
  await p.route("**/api/notifications/read", (r) =>
    r.fulfill({ json: { ok: true } }),
  );
  await p.goto(`${s.base}${path}`);
  await p.waitForSelector("#den-bell");
  return p;
}

async function openBell(p: Page): Promise<void> {
  if (!(await p.locator("#den-bell-pop").isVisible()))
    await p.click("#den-bell");
  await p
    .locator('#den-bell-pop [data-kind="waiting"]:has(a[data-peek="planner"])')
    .waitFor();
}

const plannerRow = (p: Page) =>
  p.locator("#den-bell-pop [data-kind]", {
    has: p.locator(`a[data-peek="planner"]`),
  });

async function peek(p: Page): Promise<void> {
  await openBell(p);
  await plannerRow(p).locator('a[data-bell="open"]').click();
  await p.locator("dialog#den-peek[open]").waitFor({ timeout: 10_000 });
}

const allClosed = (p: Page) =>
  p.evaluate(() =>
    (
      ((window as unknown as { __socks?: WebSocket[] }).__socks ??
        []) as WebSocket[]
    ).every((x) => x.readyState >= 2),
  );

async function closedOrExplain(p: Page): Promise<void> {
  await eventually(() => allClosed(p)).catch(async (e: Error) => {
    throw new Error(
      `${e.message}: a socket was still open after the peek closed\n${await peekState(p).catch(() => "?")}`,
    );
  });
}

const peekState = (p: Page) =>
  p.evaluate(() => {
    const dlg = document.querySelector("dialog#den-peek");
    const a = document.activeElement;
    return JSON.stringify({
      conn: dlg?.getAttribute("data-conn"),
      following: dlg?.hasAttribute("data-following"),
      sockets: (
        ((window as unknown as { __socks?: WebSocket[] }).__socks ??
          []) as WebSocket[]
      ).map((x) => `${new URL(x.url).pathname}:${x.readyState}`),
      focus: `${a?.tagName ?? ""}.${typeof a?.className === "string" ? a.className : ""}`,
      textareas: document.querySelectorAll(
        "#den-peek [data-peek-term] textarea",
      ).length,
    });
  });

async function eventually(
  pred: () => Promise<boolean> | boolean,
  ms = 10_000,
): Promise<void> {
  const end = Date.now() + ms;
  while (!(await pred())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe.each([1280, 390])("issue 791: Peek (%i px)", (width) => {
  it("a click on the agent's bell row opens its live terminal over the page; typing reaches it; the page stays", async () => {
    if (skip()) return;
    const p = await open(width);
    let read: unknown = null;
    await p.unroute("**/api/notifications/read");
    await p.route("**/api/notifications/read", (r) => {
      read = r.request().postDataJSON();
      return r.fulfill({ json: { ok: true } });
    });
    await peek(p);
    expect(new URL(p.url()).pathname).toBe("/services");
    const d = p.locator("dialog#den-peek");
    await expect(
      d.getByRole("heading", { level: 2 }).textContent(),
    ).resolves.toBe("planner");
    expect(await d.getAttribute("data-dk-report")).not.toBeNull();
    await eventually(() => read !== null);
    expect(read).toEqual({ subject: "agent:planner", seen: true });
    await p
      .locator('dialog#den-peek[data-conn="live"]')
      .waitFor({ timeout: 15_000 })
      .catch(async (e: Error) => {
        const conn = await d.getAttribute("data-conn").catch(() => "?");
        const status = await d
          .locator("[role=status]")
          .allTextContents()
          .catch(() => []);
        const socks = await p
          .evaluate(() =>
            (
              ((window as unknown as { __socks?: WebSocket[] }).__socks ??
                []) as WebSocket[]
            ).map((x) => `${new URL(x.url).pathname}:${x.readyState}`),
          )
          .catch(() => ["?"]);
        const xterm = await d
          .locator("textarea")
          .count()
          .catch(() => -1);
        throw new Error(
          `${e.message}\npeek data-conn=${conn} status=${JSON.stringify(status)} pageerrors=${JSON.stringify(errors)} sockets=${JSON.stringify(socks)} xterm=${xterm}`,
        );
      });
    const fingerScroll = d.locator('[data-term="screen"]');
    await fingerScroll.waitFor({ timeout: 15_000 });
    expect(
      await fingerScroll.evaluate((e) => getComputedStyle(e).touchAction),
    ).toBe("pinch-zoom");
    const mark = `peek-${Math.random().toString(36).slice(2, 8)}`;
    pty.emit(`${mark}$ `);
    await p.waitForFunction(
      (m) =>
        document
          .querySelector("#den-peek [data-peek-term]")
          ?.textContent?.includes(m),
      mark,
      { timeout: 15_000 },
    );
    await expect(
      d.locator("[data-peek-foot]").textContent(),
    ).resolves.toContain("planner");
    const writes = pty.writes.length;
    await p.focus("#den-peek .xterm-helper-textarea");
    const atKey = await peekState(p);
    await p.keyboard.type("y");
    await eventually(() =>
      Buffer.concat(pty.writes.slice(writes)).toString().includes("y"),
    ).catch(async (e: Error) => {
      const now = await peekState(p).catch(() => "?");
      throw new Error(
        `${e.message}: the typed key never reached the PTY (${pty.writes.length - writes} writes since)\nat the key: ${atKey}\nafter: ${now}`,
      );
    });
    expect(await d.locator('[data-peek="layout"]').getAttribute("href")).toBe(
      PLANNER,
    );
    await p.keyboard.press("Escape");
    await d.waitFor({ state: "detached" });
    await closedOrExplain(p);
    await eventually(() =>
      p.evaluate(
        () => document.activeElement?.getAttribute("data-peek") === "planner",
      ),
    );
    expect(Buffer.concat(pty.writes.slice(writes)).toString()).not.toContain(
      "\x1b",
    );
    await p.context().close();
  }, 90_000);

  it("a repaint of the bell keeps the focus on the row it was on", async () => {
    if (skip()) return;
    const p = await open(width);
    await openBell(p);
    for (const agent of ["planner", "reviewer"]) {
      await p.locator(`#den-bell-pop a[data-peek="${agent}"]`).focus();
      await p.evaluate(() => {
        for (const x of document.querySelectorAll("#den-bell-pop [data-bell]"))
          (x as HTMLElement).dataset.old = "1";
        window.dispatchEvent(new Event("focus"));
      });
      await p.waitForFunction(
        () => !document.querySelector("#den-bell-pop [data-old]"),
      );
      expect(
        await p.evaluate(() =>
          document.activeElement?.getAttribute("data-peek"),
        ),
      ).toBe(agent);
    }
    await p.context().close();
  });

  it("× closes it (and the dim area on a desk, the back arrow on a phone)", async () => {
    if (skip()) return;
    const p = await open(width);
    await peek(p);
    await p.locator('#den-peek [data-dk="close"]').click();
    await p.locator("dialog#den-peek").waitFor({ state: "detached" });
    await closedOrExplain(p);
    await peek(p);
    if (width > 640) {
      await p.mouse.click(5, 855);
    } else {
      await p.locator('#den-peek [data-peek="back"]').click();
    }
    await p.locator("dialog#den-peek").waitFor({ state: "detached" });
    await closedOrExplain(p);
    await p.context().close();
  }, 90_000);

  it("the page behind keeps its scroll: open and close a peek, and it hasn't moved", async () => {
    if (skip()) return;
    const p = await open(width);
    const pane = ".services-pane";
    await p.waitForSelector(pane);
    await p.evaluate((sel) => {
      const sc = document.querySelector<HTMLElement>(sel)!;
      const st = document.createElement("style");
      st.textContent = `${sel}::after { content: ""; display: block; flex: none; height: 4000px; }`;
      document.head.appendChild(st);
      sc.scrollTop = 600;
    }, pane);
    const scrollOf = () => p.$eval(pane, (el) => (el as HTMLElement).scrollTop);
    await p.waitForFunction(
      (sel) => {
        const el = document.querySelector<HTMLElement>(sel)!;
        const w = window as unknown as { __st?: [string, number] };
        const k = `${el.scrollHeight}:${el.scrollTop}`;
        if (w.__st?.[0] !== k) w.__st = [k, Date.now()];
        return Date.now() - w.__st[1] >= 1000;
      },
      pane,
      { polling: 200, timeout: 20_000 },
    );
    const before = await scrollOf();
    expect(before).toBeGreaterThan(0);
    await peek(p);
    await p.keyboard.press("Escape");
    await p.locator("dialog#den-peek").waitFor({ state: "detached" });
    expect(await scrollOf()).toBe(before);
    await p.context().close();
  }, 90_000);

  it("another agent needs you: a strip offers Switch, and switching keeps one panel", async () => {
    if (skip()) return;
    const p = await open(width);
    await peek(p);
    const sw = p.locator('#den-peek [data-peek="switch"]');
    await sw.waitFor({ timeout: 10_000 });
    expect(await sw.getAttribute("data-agent")).toBe("reviewer");
    await sw.click();
    await eventually(
      async () =>
        (await p
          .locator("#den-peek")
          .getByRole("heading", { level: 2 })
          .textContent()) === "reviewer",
    );
    expect(await p.locator("dialog#den-peek").count()).toBe(1);
    await p.context().close();
  }, 90_000);

  it("the row's Open in Agents link goes to the page, as the row did", async () => {
    if (skip()) return;
    const p = await open(width);
    await openBell(p);
    await plannerRow(p).locator('a[data-bell="page"]').click();
    await p.waitForURL(/\/agents\?project=north&agent=planner/);
    await p.context().close();
  }, 90_000);
});

describe("issue 791: Peek on a phone is a full-screen sheet", () => {
  it("390 px: the panel fills the screen, with the back arrow", async () => {
    if (skip()) return;
    const p = await open(390);
    await peek(p);
    const box = await p.locator("dialog#den-peek").boundingBox();
    expect(Math.round(box!.width)).toBe(390);
    expect(Math.round(box!.height)).toBe(860);
    expect(await p.locator('#den-peek [data-peek="back"]').isVisible()).toBe(
      true,
    );
    await p.context().close();
  }, 90_000);
});

describe("issue 1821: the server agent's bell row opens Peek on its own terminal", () => {
  it("a /server-agent row opens the server agent's session, not a project agent's of the same name", async () => {
    if (skip()) return;
    const host = await connectHost(sessionPaths(s.stateDir).socket);
    const twin = await host.start({
      name: "acme-north:server",
      cwd: s.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    const twinPty = s.made.at(-1)!;
    const own = await host.start({
      name: "acme-den-server:server",
      cwd: s.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    const ownPty = s.made.at(-1)!;
    host.close();
    s.seed({
      id: "server",
      persona: "builder",
      runtime: "den-claude",
      workspace: "north",
      session: { backend: "den-pty", id: twin.ref.id },
      sessionName: "acme-north:server",
    });
    s.seed({
      id: "server",
      persona: "server",
      runtime: "den-claude",
      workspace: "den-server",
      session: { backend: "den-pty", id: own.ref.id },
      sessionName: "acme-den-server:server",
    });
    const st = new NotificationStore(s.stateDir);
    st.add({
      kind: "waiting",
      subject: "agent:server",
      scope: "workspace/den-server",
      text: "server needs your permission",
      link: "/server-agent",
      source: "hub",
    });
    try {
      const p = await open(1280);
      await p.click("#den-bell");
      const a = p.locator(
        '#den-bell-pop a[data-bell="open"][data-peek="server"]',
      );
      await a.waitFor();
      expect(await a.getAttribute("href")).toBe("/server-agent");
      await a.click();
      const d = p.locator('dialog#den-peek[data-conn="live"]');
      await d.waitFor({ timeout: 15_000 });
      expect(new URL(p.url()).pathname).toBe("/services");
      const mark = `own-${Math.random().toString(36).slice(2, 8)}`;
      ownPty.emit(`${mark}$ `);
      await p.waitForFunction(
        (m) =>
          document
            .querySelector("#den-peek [data-peek-term]")
            ?.textContent?.includes(m),
        mark,
        { timeout: 15_000 },
      );
      const ownAt = ownPty.writes.length;
      const twinAt = twinPty.writes.length;
      await p.focus("#den-peek .xterm-helper-textarea");
      await p.keyboard.type("y");
      await eventually(() =>
        Buffer.concat(ownPty.writes.slice(ownAt)).toString().includes("y"),
      );
      expect(twinPty.writes.length).toBe(twinAt);
      expect(await d.locator('[data-peek="layout"]').getAttribute("href")).toBe(
        "/server-agent",
      );
      await p.keyboard.press("Escape");
      await p.locator("dialog#den-peek").waitFor({ state: "detached" });
      await p.context().close();
    } finally {
      st.remove((n) => n.subject === "agent:server");
    }
  }, 90_000);
});

describe("issue 791: the panel never resizes the agent's terminal for the full view", () => {
  it("over the Agents page with the agent's pane open: opening and closing the peek leave the PTY's size alone", async () => {
    if (skip()) return;
    const p = await open(1440, `/agents?open=${sid}`);
    await p.locator(`[data-id="${sid}"][data-cols]`).waitFor({
      timeout: 20_000,
    });
    let seen = -1;
    let quietSince = 0;
    await eventually(async () => {
      const [c, r] = pty.resizes.at(-1) ?? [0, 0];
      const pane = await p.evaluate((id) => {
        const el = document.querySelector<HTMLElement>(
          `.pane[data-id="${id}"]`,
        );
        return [Number(el?.dataset.cols ?? 0), Number(el?.dataset.rows ?? 0)];
      }, sid);
      if (c === 0 || c !== pane[0] || r !== pane[1]) return false;
      if (pty.resizes.length !== seen) {
        seen = pty.resizes.length;
        quietSince = Date.now();
      }
      return Date.now() - quietSince >= 500;
    }, 20_000);
    const before = pty.resizes.length;
    const size = pty.resizes.at(-1)!;
    await peek(p);
    await p
      .locator('dialog#den-peek[data-conn="live"][data-following]')
      .waitFor({ timeout: 15_000 });
    expect(
      pty.resizes
        .slice(before)
        .filter(([c, r]) => c !== size[0] || r !== size[1]),
    ).toEqual([]);
    await p.keyboard.press("Escape");
    await p.locator("dialog#den-peek").waitFor({ state: "detached" });
    await p
      .locator(`[data-id="${sid}"][data-cols][data-viewers="1"]`)
      .waitFor({ timeout: 15_000 });
    expect(pty.resizes.at(-1)).toEqual(size);
    await p.context().close();
  }, 90_000);

  it("a bell update while the terminal loads: it still goes live", async () => {
    if (skip()) return;
    const p = await open(1280);
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await p.route("**/vendor/xterm.mjs*", async (r) => {
      await held;
      await r.continue();
    });
    let lists = 0;
    p.on("response", (r) => {
      if (new URL(r.url()).pathname === "/api/sessions") lists += 1;
    });
    await peek(p);
    const from = lists;
    await eventually(() => lists >= from + 2, 15_000);
    release();
    await p
      .locator('dialog#den-peek[data-conn="live"]')
      .waitFor({ timeout: 15_000 });
    await p.context().close();
  }, 60_000);

  it("a drop while it's open: it says it's connecting until it's back, then typing reaches the agent again", async () => {
    if (skip()) return;
    const p = await open(1280);
    await peek(p);
    await p
      .locator('dialog#den-peek[data-conn="live"]')
      .waitFor({ timeout: 15_000 });
    await p.evaluate(() => {
      const dlg = document.querySelector("dialog#den-peek")!;
      const was: string[] = [];
      (window as unknown as { __conns: string[] }).__conns = was;
      new MutationObserver((rs) => {
        for (const r of rs) was.push(r.oldValue ?? "");
      }).observe(dlg, {
        attributes: true,
        attributeFilter: ["data-conn"],
        attributeOldValue: true,
      });
    });
    const ios = (open: boolean) =>
      p.evaluate(
        (o) =>
          (
            ((window as unknown as { __socks?: WebSocket[] }).__socks ??
              []) as WebSocket[]
          ).filter(
            (x) =>
              new URL(x.url).pathname.endsWith("/io") &&
              (!o || x.readyState === WebSocket.OPEN),
          ).length,
        open,
      );
    expect(await ios(true)).toBe(1);
    await p.evaluate(() =>
      (
        ((window as unknown as { __socks?: WebSocket[] }).__socks ??
          []) as WebSocket[]
      )
        .find(
          (x) =>
            new URL(x.url).pathname.endsWith("/io") &&
            x.readyState === WebSocket.OPEN,
        )
        ?.close(1000),
    );
    await eventually(
      async () => (await ios(false)) >= 2 && (await ios(true)) === 1,
    );
    await p
      .locator('dialog#den-peek[data-conn="live"]')
      .waitFor({ timeout: 15_000 });
    const conns = await p.evaluate(() => [
      ...(window as unknown as { __conns: string[] }).__conns,
      document.querySelector("dialog#den-peek")?.getAttribute("data-conn"),
    ]);
    expect(conns).toEqual(["live", "connecting", "live"]);
    await p.waitForFunction(
      () => (window as unknown as { __caughtUp: number }).__caughtUp >= 2,
    );
    const writes = pty.writes.length;
    await p.focus("#den-peek .xterm-helper-textarea");
    await p.keyboard.type("z");
    await eventually(() =>
      Buffer.concat(pty.writes.slice(writes)).toString().includes("z"),
    );
    await p.context().close();
  }, 60_000);

  it("raised no page errors", () => {
    if (skip()) return;
    expect(errors).toEqual([]);
  });
});
