import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Locator, Page } from "playwright";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { nameResizeLoops } from "./helpers/resize-loop.js";

let s: AgentsPageServer | null = null;
let host: HostClient | null = null;
let browser: Browser | null = null;
let latest = "";
const SHOTS = process.env.DEN_AGENTS_SHOTS;
const errors: string[] = [];
const TOKEN = "5f0c2d1e-3a4b-4c5d-8e9f-0a1b2c3d4e5f";
const sid: Record<string, string> = {};
const pid: Record<string, number> = {};
let MOD: "Meta" | "Control" = "Control";

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine = (
      ["firefox", "webkit"].includes(process.env.DEN_TERMINAL_BROWSER ?? "")
        ? process.env.DEN_TERMINAL_BROWSER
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
  const agents: Array<[string, string, string | null]> = [
    ["planner", "den-claude", TOKEN],
    ["coder", "codex", null],
    ["shell", "", null],
  ];
  for (const [id, runtime, token] of agents) {
    const info = await host.start({
      name: `acme-north:${id}`,
      cwd: s.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    sid[id] = info.ref.id;
    pid[id] = s.made.length - 1;
    if (runtime)
      s.seed({
        id,
        persona: id === "planner" ? "planner" : "builder",
        runtime,
        workspace: "north",
        session: { backend: "den-pty", id: info.ref.id },
        sessionName: `acme-north:${id}`,
        ...(token ? { resumeToken: token } : {}),
      });
    pty(id).emit(`${id} ready\r\n$ `);
  }
  const ws = s.wsDir("north");
  fs.mkdirSync(path.join(ws, "src"), { recursive: true });
  fs.writeFileSync(path.join(ws, "src", "x.ts"), "export {};\n");
  fs.mkdirSync(path.join(s.tmp, "outside"), { recursive: true });
  fs.writeFileSync(path.join(s.tmp, "outside", "y.ts"), "y\n");
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [host, s],
  });
});

const skip = () => !browser;
const whereText = (bar: Locator) =>
  bar.evaluate((el) => {
    const c = el
      .querySelector("[data-pane-where]")!
      .cloneNode(true) as HTMLElement;
    c.querySelector("[data-state-line]")?.remove();
    return (c.textContent ?? "").split(" · ");
  });
const pty = (id: string) => s!.made[pid[id]]!;
const typed = (id: string, from: number) =>
  Buffer.concat(pty(id).writes.slice(from)).toString("latin1");
const transcript = () =>
  path.join(s!.tmp, "home", ".claude", "projects", "-seeded", `${TOKEN}.jsonl`);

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

function focusTrace(): void {
  const w = window as unknown as {
    __trace: string[];
    __sent: Record<string, number>;
    __heard: string[];
  };
  w.__trace = [];
  w.__sent = {};
  w.__heard = [];
  const t0 = performance.now();
  const log = (m: string) =>
    w.__trace.push(`${Math.round(performance.now() - t0)} ms ${m}`);
  const where = (el: EventTarget | null) => {
    const e = el instanceof Element ? el : null;
    const id = e?.closest("[data-id]")?.getAttribute("data-id");
    return e ? `${e.tagName.toLowerCase()}@${id?.slice(0, 8) ?? "-"}` : "none";
  };
  for (const t of ["pointerdown", "focusin"] as const)
    document.addEventListener(t, (e) => log(`${t} ${where(e.target)}`), true);
  document.addEventListener(
    "keydown",
    (e) => log(`key ${e.key} in ${where(document.activeElement)}`),
    true,
  );
  const W = window.WebSocket;
  window.WebSocket = class extends W {
    constructor(u: string | URL, pr?: string | string[]) {
      super(u, pr);
      const parts = new URL(String(u)).pathname.split("/");
      if (parts.at(-1) !== "io") return;
      const id = (parts.at(-2) ?? "").slice(0, 8);
      this.addEventListener("open", () => log(`socket ${id} open`));
      const send = this.send.bind(this);
      this.send = (d) => {
        if (typeof d !== "string") w.__sent[id] = (w.__sent[id] ?? 0) + 1;
        send(d);
      };
      this.addEventListener("close", () => log(`socket ${id} closed`));
      this.addEventListener("message", (e) => {
        if (typeof e.data !== "string") return;
        const type = /"type":"([a-z]+)"/.exec(e.data)?.[1];
        if (type === "session") w.__heard.push(id);
        if (type === "session" || type === "lead") log(`socket ${id} ${type}`);
      });
    }
  } as typeof WebSocket;
}

async function keyboardTrail(p: Page): Promise<string> {
  const names = Object.keys(sid);
  const ids = names.map((k) => `${k}=${sid[k]!.slice(0, 8)}`).join(" ");
  const got = names.map((k) => `${k}=${pty(k).writes.length}`).join(" ");
  const { trace, sent } = await p
    .evaluate(() => {
      const w = window as unknown as {
        __trace: string[];
        __sent: Record<string, number>;
      };
      return { trace: w.__trace, sent: w.__sent };
    })
    .catch(() => ({ trace: [] as string[], sent: {} }));
  const kept =
    trace.length > 60
      ? [...trace.slice(0, 20), "…", ...trace.slice(-40)]
      : trace;
  return [
    `agents: ${ids}`,
    `key sends per socket: ${JSON.stringify(sent)}`,
    `writes each session got: ${got}`,
    ...kept,
  ].join("\n");
}

async function page(url: string, stub = true, trace = false): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  await ctx.addInitScript(
    ([v, stubbed]) => {
      try {
        for (const k of ["den-changelog-seen", "acme-changelog-seen"])
          localStorage.setItem(k, v);
      } catch {
        /* empty */
      }
      if (!stubbed) return;
      const w = window as unknown as {
        __opened: unknown[][];
        __copied: string[];
      };
      w.__opened = [];
      w.__copied = [];
      window.open = (...a: unknown[]) => {
        w.__opened.push(a);
        return null;
      };
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        w.__opened.push([this.href, this.target, this.rel]);
      };
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: (t: string) => {
            w.__copied.push(t);
            return Promise.resolve();
          },
        },
      });
    },
    [latest, stub] as const,
  );
  if (trace) await ctx.addInitScript(focusTrace);
  await nameResizeLoops(ctx, (line) => console.warn(line));
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(`${url}: console: ${m.text()}`);
  });
  await p.goto(`${s!.base}${url}`);
  await p.waitForSelector("#agl:not([aria-busy]) .agr", { timeout: 20_000 });
  MOD = (await p.evaluate(() => {
    const n = navigator as Navigator & {
      userAgentData?: { platform?: string };
    };
    return /mac|iphone|ipad/i.test(
      n.userAgentData?.platform || n.platform || "",
    );
  }))
    ? "Meta"
    : "Control";
  return p;
}

async function termUp(p: Page, id: string): Promise<void> {
  await p.waitForFunction(
    (i) =>
      (
        document.querySelector(`.pane[data-id="${i}"] .xterm-rows`)
          ?.textContent ?? ""
      ).includes("ready"),
    sid[id],
    { timeout: 20_000 },
  );
}

const opened = (p: Page) =>
  p.evaluate(() => (window as unknown as { __opened: unknown[][] }).__opened);
const copied = (p: Page) =>
  p.evaluate(() => (window as unknown as { __copied: string[] }).__copied);

async function cell(
  p: Page,
  id: string,
  col: number,
  row: number,
): Promise<{ x: number; y: number }> {
  return p.$eval(
    `.pane[data-id="${sid[id]}"]`,
    (el, [c, r]) => {
      const scr = el.querySelector(".xterm-screen")!.getBoundingClientRect();
      const cols = Number((el as HTMLElement).dataset.cols);
      const rows = Number((el as HTMLElement).dataset.rows);
      return {
        x: scr.left + (c + 0.5) * (scr.width / cols),
        y: scr.top + (r + 0.5) * (scr.height / rows),
      };
    },
    [col, row] as const,
  );
}

async function linkAt(
  p: Page,
  id: string,
  col: number,
  row: number,
): Promise<boolean> {
  const at = await cell(p, id, col, row);
  await p.mouse.move(at.x, at.y + 400);
  await p.mouse.move(at.x, at.y, { steps: 2 });
  const pointer = () =>
    p.$eval(
      `.pane[data-id="${sid[id]}"]`,
      (e) => e.querySelector(".xterm-cursor-pointer") !== null,
    );
  try {
    await eventually(pointer, 1_500);
    return true;
  } catch {
    return false;
  }
}

async function modClick(p: Page, id: string, col: number, row: number) {
  const at = await cell(p, id, col, row);
  await p.mouse.move(at.x, at.y, { steps: 2 });
  await p.keyboard.down(MOD);
  await p.mouse.click(at.x, at.y);
  await p.keyboard.up(MOD);
}

describe("an agent's pane as a terminal (AG-4b)", () => {
  it.each([
    ["planner", "Claude Code: ESC CR", "a\u001b\rb\r"],
    ["coder", "Codex: Ctrl+J", "a\nb\r"],
    ["shell", "a plain session: Enter", "a\rb\r"],
  ])(
    "Shift+Enter in %s's pane is its soft newline (%s), and no CR goes with it",
    async (id, _what, want) => {
      if (skip()) return;
      const p = await page(`/agents?open=${sid[id]}&layout=tabs`);
      await termUp(p, id);
      await p.click(`.pane[data-id="${sid[id]}"] .term`);
      const from = pty(id).writes.length;
      await p.keyboard.type("a");
      await p.keyboard.press("Shift+Enter");
      await p.keyboard.type("b");
      await p.keyboard.press("Enter");
      await eventually(() => typed(id, from).length >= want.length);
      await new Promise((r) => setTimeout(r, 200));
      expect(JSON.stringify(typed(id, from))).toBe(JSON.stringify(want));
      await p.context().close();
    },
    60_000,
  );

  it.each([
    ["planner", "Claude Code"],
    ["coder", "Codex"],
    ["shell", "a plain session"],
  ])(
    'issue 2973: "/" and "/help" + Enter typed in %s\'s pane (%s) reach it unchanged',
    async (id) => {
      if (skip()) return;
      const p = await page(`/agents?open=${sid[id]}&layout=tabs`);
      await termUp(p, id);
      await p
        .locator(`[data-id="${sid[id]}"]`)
        .getByRole("textbox", { name: "Terminal input" })
        .focus();
      const from = pty(id).writes.length;
      await p.keyboard.type("/");
      await eventually(() => typed(id, from).length >= 1);
      expect(JSON.stringify(typed(id, from))).toBe(JSON.stringify("/"));
      await p.keyboard.type("help");
      await p.keyboard.press("Enter");
      await eventually(() => typed(id, from) === "/help\r");
      await p.context().close();
    },
    60_000,
  );

  it("D66: Shift+Enter in Claude Code's pane stays ESC CR, in one write, when the list no longer has its row (another workspace in scope)", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=tabs`);
    await termUp(p, "planner");
    await p.route("**/api/sessions*", async (r) => {
      const res = await r.fetch();
      const body = (await res.json()) as { sessions?: { id: string }[] };
      body.sessions = (body.sessions ?? []).filter((x) => x.id !== sid.planner);
      await r.fulfill({ response: res, json: body });
    });
    await p.evaluate(() =>
      (
        window as unknown as { denAgentsRefresh?: () => Promise<void> }
      ).denAgentsRefresh?.(),
    );
    await p.waitForFunction(
      (i) => !document.querySelector(`#agl button.agr[data-id="${i}"]`),
      sid.planner,
      { timeout: 15_000 },
    );
    await p.click(`.pane[data-id="${sid.planner}"] .term`);
    const from = pty("planner").writes.length;
    await p.keyboard.type("a");
    await p.keyboard.press("Shift+Enter");
    await p.keyboard.type("b");
    await eventually(() => typed("planner", from).includes("b"));
    await new Promise((r) => setTimeout(r, 200));
    expect(JSON.stringify(typed("planner", from))).toBe(
      JSON.stringify("a\u001b\rb"),
    );
    expect(
      pty("planner")
        .writes.slice(from)
        .some((w) => w.toString("latin1") === "\u001b\r"),
    ).toBe(true);
    await p.context().close();
  }, 60_000);

  it("the session's name: Claude Code's /rename shows in the header, the tab, the list and ⌘K; a Den rename after it wins", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=tabs`);
    await termUp(p, "planner");
    const bar = p.locator(`.pane[data-id="${sid.planner}"] .bar2`);
    const tab = p.locator(`#agr [role="tab"][data-id="${sid.planner}"]`);
    const row = p.locator(`.agr[data-id="${sid.planner}"]`);
    expect(await whereText(bar)).toEqual(["north", "den-claude"]);
    fs.appendFileSync(
      transcript(),
      JSON.stringify({ type: "custom-title", customTitle: '"api spike"' }) +
        "\n",
    );
    await eventually(
      async () =>
        (await whereText(bar)).join("|") === "north|den-claude|api spike",
      8_000,
    );
    expect((await bar.locator("b").textContent())?.trim()).toBe("planner");
    expect(await tab.locator(".tn").textContent()).toBe("planner");
    expect(await tab.locator(".tm").textContent()).toBe(
      "planner · north · api spike",
    );
    expect(await row.locator(".nm").textContent()).toContain("api spike");
    const listed = (
      (await (await fetch(`${s!.base}/api/sessions`)).json()) as {
        sessions: Record<string, unknown>[];
      }
    ).sessions.find((x) => x.agent === "planner");
    expect(listed).toMatchObject({ sessionTitle: "api spike" });
    expect(listed).not.toHaveProperty("sessionName");
    expect(String(listed?.name)).toMatch(/:planner$/);
    await p.click("#den-search");
    await p.fill("#den-pal-q", "api spike");
    await p
      .locator("#den-pal-list")
      .getByRole("option")
      .filter({
        has: p.getByText("Agents › north / planner · api spike", {
          exact: true,
        }),
      })
      .waitFor();
    expect(
      await p
        .locator('#den-pal-list li[role="option"] .den-pal-l')
        .first()
        .textContent(),
    ).toBe("Agents › north / planner · api spike");
    await p.keyboard.press("Escape");
    if (SHOTS) {
      await p.setViewportSize({ width: 1440, height: 900 });
      await bar.screenshot({ path: path.join(SHOTS, "header-name-1440.png") });
      await p.screenshot({
        path: path.join(SHOTS, "header-name-page-1440.png"),
      });
    }
    await tab.dblclick();
    const input = p.locator(`#agr .agtab-w[data-id="${sid.planner}"] input`);
    await input.fill("Night watch");
    await input.press("Enter");
    await eventually(
      async () => (await tab.locator(".tn").textContent()) === "Night watch",
    );
    await eventually(
      async () => (await whereText(bar)).join("|") === "north|den-claude",
    );
    expect((await bar.locator("b").textContent())?.trim()).toBe("Night watch");
    await p.context().close();
  }, 60_000);

  it("a Codex agent has no name of its own, and nothing breaks", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.coder}&layout=tabs`);
    await termUp(p, "coder");
    expect(
      await whereText(p.locator(`[data-id="${sid.coder}"] [data-pane-bar]`)),
    ).toEqual(["north", "codex"]);
    const list = (await (await fetch(`${s!.base}/api/sessions`)).json()) as {
      sessions: Record<string, unknown>[];
    };
    expect(list.sessions.find((x) => x.agent === "coder")).not.toHaveProperty(
      "sessionTitle",
    );
    await p.context().close();
  }, 60_000);

  it("links: URLs and OSC 8 http links open with ⌘/Ctrl-click (noopener); javascript: never; paths inside the workspace open a menu (Download, the editor, Copy path); outside ones aren't links", async () => {
    if (skip()) return;
    await s!.settings({ editor_open: null });
    const p = await page(`/agents?open=${sid.planner}&layout=tabs`);
    await termUp(p, "planner");
    const lines = [
      "url https://example.test/docs here",
      "osc \u001b]8;;https://example.test/osc\u0007OSC LINK\u001b]8;;\u0007 end",
      "bad \u001b]8;;javascript:alert(1)\u0007JS LINK\u001b]8;;\u0007 end",
      "in src/x.ts:10 ok",
      "out ../../outside/y.ts and /etc/hosts",
      "missing src/nope.ts:3",
    ];
    pty("planner").emit("\u001b[2J\u001b[H" + lines.join("\r\n") + "\r\n");
    await p.waitForFunction(
      (i) =>
        (
          document.querySelector(`.pane[data-id="${i}"] .xterm-rows`)
            ?.textContent ?? ""
        ).includes("missing src/nope.ts"),
      sid.planner,
    );
    expect(await linkAt(p, "planner", 10, 0)).toBe(true);
    expect(await linkAt(p, "planner", 1, 0)).toBe(false);
    expect(await linkAt(p, "planner", 6, 1)).toBe(true);
    expect(await linkAt(p, "planner", 6, 2)).toBe(false);
    expect(await linkAt(p, "planner", 6, 3)).toBe(true);
    if (SHOTS)
      await p
        .locator(`.pane[data-id="${sid.planner}"]`)
        .screenshot({ path: path.join(SHOTS, "link-hover-1440.png") });
    expect(await linkAt(p, "planner", 8, 4)).toBe(false);
    expect(await linkAt(p, "planner", 30, 4)).toBe(false);
    expect(await linkAt(p, "planner", 12, 5)).toBe(false);

    const at = await cell(p, "planner", 10, 0);
    await p.mouse.click(at.x, at.y);
    await p.waitForTimeout(200);
    expect(await opened(p)).toEqual([]);
    await modClick(p, "planner", 10, 0);
    await eventually(async () => (await opened(p)).length === 1);
    await modClick(p, "planner", 6, 1);
    await eventually(async () => (await opened(p)).length === 2);
    expect(await opened(p)).toEqual([
      ["https://example.test/docs", "_blank", "noopener noreferrer"],
      ["https://example.test/osc", "_blank", "noopener noreferrer"],
    ]);
    await modClick(p, "planner", 6, 2);
    await p.waitForTimeout(300);
    expect((await opened(p)).length).toBe(2);
    await modClick(p, "planner", 6, 3);
    const menu = p.locator('.den-pop[role="menu"]');
    await menu.waitFor();
    expect(await menu.locator(".den-mi").allTextContents()).toEqual([
      "Download",
      "Copy path",
    ]);
    await menu.getByRole("menuitem", { name: "Copy path" }).click();
    const abs = fs.realpathSync(path.join(s!.wsDir("north"), "src", "x.ts"));
    await eventually(async () => (await copied(p)).length === 1);
    expect(await copied(p)).toEqual([abs]);
    await p.getByText("Copied", { exact: true }).first().waitFor();
    await modClick(p, "planner", 8, 4);
    await p.waitForTimeout(300);
    expect((await copied(p)).length).toBe(1);
    expect((await opened(p)).length).toBe(2);
    await p.context().close();

    expect(await s!.settings({ editor_open: "zed" })).toBe(200);
    const q = await page(`/agents?open=${sid.planner}&layout=tabs`);
    await q.waitForSelector(`.pane[data-id="${sid.planner}"] .xterm-screen`);
    await q.waitForTimeout(300);
    pty("planner").emit("\u001b[2J\u001b[Hin src/x.ts:10 ok\r\n");
    await q.waitForFunction(
      (i) =>
        (
          document.querySelector(`.pane[data-id="${i}"] .xterm-rows`)
            ?.textContent ?? ""
        ).includes("in src/x.ts:10 ok"),
      sid.planner,
    );
    expect(await linkAt(q, "planner", 6, 0)).toBe(true);
    await modClick(q, "planner", 6, 0);
    const qm = q.locator('.den-pop[role="menu"]');
    await qm.waitFor();
    expect(await qm.locator(".den-mi").allTextContents()).toEqual([
      "Download",
      "Open in Zed",
      "Copy path",
    ]);
    await qm.getByRole("menuitem", { name: "Open in Zed" }).click();
    await eventually(async () => (await opened(q)).length === 1);
    expect(await opened(q)).toEqual([[`zed://file${abs}:10`, "_self"]]);
    expect(await copied(q)).toEqual([]);
    await q.context().close();
    await s!.settings({ editor_open: null });
  }, 90_000);

  it("issue 3057: a long URL the agent broke over rows itself opens whole from any of its rows; a short one at a row's end stays itself", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=tabs`);
    const pane = `[data-id="${sid.planner}"][data-cols]`;
    await p.waitForSelector(pane);
    const cols = Number(
      await p.$eval(pane, (e) => (e as HTMLElement).dataset.cols),
    );
    const long = (n: number) =>
      `https://hub.north.example.com/acme/a/${"record-slug-".repeat(60)}`.slice(
        0,
        n - 37,
      ) + "#0f3a9c1e-5b2d-4e8f-9a7c-1d2e3f4a5b6c";
    let screens = 0;
    const show = (text: string) => {
      const end = `END3057-${++screens}.`;
      return eventually(async () => {
        pty("planner").emit(`\u001b[2J\u001b[H${text}\r\n${end}\r\n`);
        return p
          .waitForFunction(
            ([sel, mark]) =>
              (document.querySelector(sel!)?.textContent ?? "").includes(mark!),
            [pane, end],
            { timeout: 1_000 },
          )
          .then(
            () => true,
            () => false,
          );
      }, 20_000);
    };
    const clickOpens = async (col: number, row: number) => {
      const before = (await opened(p)).length;
      expect(await linkAt(p, "planner", col, row)).toBe(true);
      await modClick(p, "planner", col, row);
      await eventually(async () => (await opened(p)).length > before);
      return String((await opened(p))[before]![0]);
    };
    const two = long(cols + 40);
    const cut = cols - 5;
    await show(`see (${two.slice(0, cut)}\r\n${two.slice(cut)}). next`);
    expect(await clickOpens(10, 0)).toBe(two);
    expect(await clickOpens(3, 1)).toBe(two);
    const w = cols - 4;
    const three = long(2 * w + 30);
    await show(
      `  see ${three.slice(0, w - 6)}\r\n  ${three.slice(w - 6, 2 * w - 8)}\r\n  ${three.slice(2 * w - 8)}`,
    );
    for (const row of [0, 1, 2]) expect(await clickOpens(10, row)).toBe(three);
    const short = "https://github.example.com/acme/den/pull/12";
    await show(`Opened ${short}\r\nand merged it.`);
    expect(await clickOpens(10, 0)).toBe(short);
    expect(await linkAt(p, "planner", 1, 1)).toBe(false);
    await p.context().close();
  }, 60_000);

  it("issue 3057: a Hub-shaped URL after a long row of text opens like a GitHub one on ⌘/Ctrl-click", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=tabs`);
    const pane = `[data-id="${sid.planner}"][data-cols]`;
    await p.waitForSelector(pane);
    const cols = Number(
      await p.$eval(pane, (e) => (e as HTMLElement).dataset.cols),
    );
    const slug = "qa-checklist-admin-branding-page-perf-716-user-level";
    const hub = `https://hub.example.test/acme/a/${slug}`;
    const gh = "https://github.example.test/acme/den/pull/735";
    const lines = [
      `Report: ${hub}`,
      `- URL: ${hub}`,
      hub,
      `| 1 | ${gh} | The judge reads every file |`,
      `${"x".repeat(Math.max(1, cols - hub.length - 8))} see ${hub}`,
    ];
    await eventually(async () => {
      pty("planner").emit(
        `\u001b[2J\u001b[H${lines.join("\r\n")}\r\nEND3057\r\n`,
      );
      return p
        .waitForFunction(
          (sel) =>
            (document.querySelector(sel)?.textContent ?? "").includes(
              "END3057",
            ),
          pane,
          { timeout: 1_000 },
        )
        .then(
          () => true,
          () => false,
        );
    }, 20_000);
    const got: string[] = [];
    for (const [row, col] of [
      [0, 20],
      [1, 20],
      [2, 20],
      [3, 10],
      [4, cols - 6],
    ] as const) {
      const before = (await opened(p)).length;
      await modClick(p, "planner", col, row);
      await eventually(
        async () => (await opened(p)).length > before,
        1_500,
      ).catch(() => undefined);
      got.push(String((await opened(p))[before]?.[0] ?? "none"));
    }
    expect(got).toEqual([hub, hub, hub, gh, hub]);
    await p.context().close();
  }, 60_000);

  it("D35: a ⌘/Ctrl-click on a URL opens a real new tab, noopener, inside the click itself and never from a timer (issue 3004; no stub: Safari's engine too)", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=tabs`, false);
    await p.waitForSelector(`.pane[data-id="${sid.planner}"] .xterm-screen`);
    await eventually(async () => {
      pty("planner").emit(
        `\u001b[2J\u001b[Hurl ${s!.base}/d35 here\r\n` +
          `osc \u001b]8;;${s!.base}/d35-osc\u0007OSC LINK\u001b]8;;\u0007 end\r\n`,
      );
      await new Promise((r) => setTimeout(r, 500));
      return p.evaluate(
        (i) =>
          (
            document.querySelector(`.pane[data-id="${i}"] .xterm-rows`)
              ?.textContent ?? ""
          )
            .replace(/\u00a0/g, " ")
            .includes("OSC LINK"),
        sid.planner,
      );
    }, 20_000);
    await p.evaluate(() => {
      const w = window as unknown as { __open3004: boolean[] };
      w.__open3004 = [];
      let inClick = false;
      document.addEventListener(
        "click",
        () => {
          inClick = true;
          setTimeout(() => (inClick = false), 0);
        },
        true,
      );
      const orig = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.target === "_blank") w.__open3004.push(inClick);
        return orig.call(this);
      };
    });
    const opens = () =>
      p.evaluate(
        () => (window as unknown as { __open3004: boolean[] }).__open3004,
      );
    const settle = () =>
      p.evaluate(
        () =>
          new Promise<void>((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r())),
          ),
      );
    for (const [row, want] of [
      [0, `${s!.base}/d35`],
      [1, `${s!.base}/d35-osc`],
    ] as const) {
      expect(await linkAt(p, "planner", 10, row)).toBe(true);
      const popup = p.context().waitForEvent("page", { timeout: 5_000 });
      await modClick(p, "planner", 10, row);
      const tab = await popup;
      await eventually(() => tab.url() !== "about:blank", 5_000).catch(
        () => undefined,
      );
      expect(tab.url()).toBe(want);
      expect(
        await tab.evaluate(() => window.opener === null).catch(() => true),
      ).toBe(true);
      await tab.close();
    }
    expect(await opens()).toEqual([true, true]);
    const pt = await cell(p, "planner", 10, 0);
    await p.mouse.click(pt.x, pt.y);
    await settle();
    expect(await opens()).toEqual([true, true]);
    await p.mouse.move(pt.x, pt.y);
    await p.mouse.down();
    await p.mouse.move(pt.x + 60, pt.y, { steps: 4 });
    await p.mouse.up();
    await settle();
    expect(await opens()).toEqual([true, true]);
    await p.mouse.move(pt.x, pt.y);
    await p.keyboard.down(MOD);
    await p.mouse.down();
    await p.mouse.move(pt.x + 500, pt.y, { steps: 6 });
    await p.mouse.up();
    await p.keyboard.up(MOD);
    await settle();
    expect(await opens()).toEqual([true, true]);
    expect(p.context().pages()).toHaveLength(1);
    const at = await cell(p, "planner", 10, 0);
    await p.mouse.move(at.x, at.y + 400);
    await p.mouse.move(at.x, at.y, { steps: 2 });
    await eventually(
      async () =>
        (await p
          .locator(`.pane[data-id="${sid.planner}"] .term`)
          .getAttribute("title")) ===
        (MOD === "Meta" ? "⌘-click to open" : "Ctrl-click to open"),
      3_000,
    );
    await p.mouse.move(at.x, at.y + 400);
    await eventually(
      async () =>
        !(await p
          .locator(`.pane[data-id="${sid.planner}"] .term`)
          .getAttribute("title")),
      3_000,
    );
    await p.context().close();
  }, 60_000);

  describe("D40: picking an agent puts the keyboard in its terminal", () => {
    const row = (id: string) => `#agl .agr[data-id="${sid[id]}"]`;
    async function typeAt(p: Page, text: string): Promise<() => string[]> {
      const from = Object.fromEntries(
        Object.keys(sid).map((id) => [id, pty(id).writes.length]),
      );
      await p.keyboard.type(text);
      return () =>
        Object.keys(sid).filter((id) => typed(id, from[id]).includes(text));
    }
    async function typedInto(p: Page, text: string): Promise<string[]> {
      const got = await typeAt(p, text);
      await new Promise((r) => setTimeout(r, 400));
      return got();
    }
    async function landedIn(p: Page, text: string): Promise<string[]> {
      const got = await typeAt(p, text);
      await eventually(() => got().length > 0, 5_000).catch(() => undefined);
      return got();
    }

    async function holdIo(p: Page): Promise<void> {
      await p.context().addInitScript(() => {
        const W = window.WebSocket;
        const held: { k: string; f: () => void }[] = [];
        const go = new Set<string>();
        (
          window as unknown as { __releaseIo: (k: string[]) => void }
        ).__releaseIo = (ks) => {
          for (const k of ks) go.add(k);
          for (const h of held.splice(0))
            if (go.has(h.k)) h.f();
            else held.push(h);
        };
        class Held extends W {
          constructor(url: string | URL, prot?: string | string[]) {
            super(url, prot);
            if (!new URL(String(url)).pathname.endsWith("/io")) return;
            const fns: Record<string, ((e: Event) => void) | null> = {
              open: null,
              message: null,
            };
            for (const k of ["open", "message"] as const) {
              Object.defineProperty(this, `on${k}`, {
                get: () => fns[k],
                set: (f) => (fns[k] = f),
              });
              super.addEventListener(k, (e) => {
                const f = () => fns[k]?.call(this, e);
                if (go.has(k)) f();
                else held.push({ k, f });
              });
            }
            const was = Object.getOwnPropertyDescriptor(this, "readyState");
            let written: number | undefined = was?.value;
            Object.defineProperty(this, "readyState", {
              get: () =>
                go.has("open") ? (written ?? super.readyState) : W.CONNECTING,
              set: (v: number) => (written = v),
            });
          }
        }
        window.WebSocket = Held as typeof WebSocket;
      });
    }
    const releaseIo = async (p: Page, gapMs = 0) => {
      const rel = (ks: string[]) =>
        p.evaluate(
          (k) =>
            (
              window as unknown as { __releaseIo: (k: string[]) => void }
            ).__releaseIo(k),
          ks,
        );
      await rel(gapMs ? ["open"] : ["open", "message"]);
      if (gapMs) {
        await new Promise((r) => setTimeout(r, gapMs));
        await rel(["message"]);
      }
    };

    it("D58: a link to an agent (⌘K, another page's Open) puts the keyboard in its terminal", async () => {
      if (skip()) return;
      const p = await page(`/agents?open=${sid.coder}&layout=focus`);
      await p.waitForSelector(`.pane[data-id="${sid.coder}"] .xterm-rows`);
      await eventually(async () =>
        (await typedInto(p, "d1")).includes("coder"),
      );
      expect(await landedIn(p, "d2")).toEqual(["coder"]);
      await p.context().close();
    }, 60_000);

    it("D58: a pointer on a tab puts the keyboard in its terminal; Enter on a tab keeps it on the tab", async () => {
      if (skip()) return;
      const p = await page(
        `/agents?open=${sid.planner},${sid.coder}&layout=tabs`,
      );
      for (const id of ["planner", "coder"])
        await p.waitForSelector(`.pane[data-id="${sid[id]}"] .xterm-rows`, {
          state: "attached",
        });
      const tab = (id: string) => `.agtab[data-id="${sid[id]}"]`;
      await p.click(tab("planner"));
      await eventually(async () =>
        (await typedInto(p, "t1")).includes("planner"),
      );
      await p.click(tab("planner"));
      await eventually(async () =>
        (await typedInto(p, "t2")).includes("planner"),
      );
      expect(await landedIn(p, "t2b")).toEqual(["planner"]);
      await p.focus(tab("coder"));
      await p.keyboard.press("Enter");
      await new Promise((r) => setTimeout(r, 300));
      expect(
        await p.evaluate(() => document.activeElement?.className ?? ""),
      ).toContain("agtab");
      expect(await typedInto(p, "t3")).toEqual([]);
      await p.context().close();
    }, 60_000);

    it("D58: a click on a tile's bar, off its buttons, puts the keyboard in that tile's terminal", async () => {
      if (skip()) return;
      const p = await page(
        `/agents?open=${sid.planner},${sid.coder}&layout=tile`,
      );
      for (const id of ["planner", "coder"])
        await p.waitForSelector(`.pane[data-id="${sid[id]}"] .xterm-rows`);
      const bar = (id: string) => `.pane[data-id="${sid[id]}"] .bar2`;
      await p.click(bar("planner"), { position: { x: 4, y: 4 } });
      await eventually(async () =>
        (await typedInto(p, "b1")).includes("planner"),
      );
      await p.click(bar("coder"), { position: { x: 4, y: 4 } });
      await eventually(async () =>
        (await typedInto(p, "b2")).includes("coder"),
      );
      expect(await landedIn(p, "b3")).toEqual(["coder"]);
      await p.context().close();
    }, 60_000);

    it("D43: a link to a running agent (?agent=&ws=) opens its pane, and typing reaches it", async () => {
      if (skip()) return;
      const p = await page(`/agents?layout=focus&ws=north&agent=planner`);
      await p.waitForSelector(`.pane[data-id="${sid.planner}"] .xterm-rows`);
      await eventually(async () =>
        (await typedInto(p, "l1")).includes("planner"),
      );
      expect(await landedIn(p, "l2")).toEqual(["planner"]);
      const q = new URL(p.url()).searchParams;
      expect(q.has("agent")).toBe(false);
      expect(q.get("open")).toBe(sid.planner);
      await p.context().close();
    }, 60_000);

    it("a new pane: click the row, type, and the agent gets it", async () => {
      if (skip()) return;
      const p = await page(`/agents?layout=focus`);
      await p.click(row("planner"));
      await p.waitForSelector(`.pane[data-id="${sid.planner}"] .xterm-rows`);
      await eventually(async () => (await typedInto(p, "q1")).length > 0);
      expect(await landedIn(p, "q2")).toEqual(["planner"]);
      await p.context().close();
    }, 60_000);

    it("a pane already open: picking its row takes the keyboard there", async () => {
      if (skip()) return;
      const p = await page(
        `/agents?open=${sid.planner},${sid.coder}&layout=tabs`,
        true,
        true,
      );
      for (const id of ["planner", "coder"])
        await p.waitForSelector(`.pane[data-id="${sid[id]}"] .xterm-rows`, {
          state: "attached",
        });
      const lands = async (id: string, text: string) => {
        await p.click(row(id));
        await eventually(async () =>
          (await typedInto(p, text)).includes(id),
        ).catch(async () => {
          throw new Error(
            `"${text}" never reached ${id}'s terminal (issue 1992). Where the keyboard went:\n${await keyboardTrail(p)}`,
          );
        });
      };
      await lands("coder", "c1");
      await lands("planner", "p1");
      expect(await landedIn(p, "p2")).toEqual(["planner"]);
      await p.context().close();
    }, 60_000);

    it("a restore's idle focus that lands after a row pick doesn't undo the pick (issue 1992)", async () => {
      if (skip()) return;
      const p = await page(
        `/agents?open=${sid.planner},${sid.coder}&layout=tabs`,
        true,
        true,
      );
      await eventually(async () =>
        p.evaluate(
          (ids) => {
            const heard = (window as unknown as { __heard: string[] }).__heard;
            return ids.every((id) => heard.includes(id));
          },
          [sid.planner, sid.coder].map((id) => id.slice(0, 8)),
        ),
      );
      await p.evaluate(`(async () => {
        const { focusTerm } = await import("/agents-layout.js");
        const b = document.querySelector('#agl button[data-id="${sid.coder}"]');
        b.focus();
        b.click();
        focusTerm("${sid.planner}", false, { ifIdle: true });
      })()`);
      await eventually(async () =>
        (await typedInto(p, "r1")).includes("coder"),
      ).catch(async () => {
        throw new Error(
          `"r1" never reached coder's terminal (issue 1992). Where the keyboard went:\n${await keyboardTrail(p)}`,
        );
      });
      expect(await landedIn(p, "r2")).toEqual(["coder"]);
      await p.context().close();
    }, 60_000);

    it("an idle focus and a row pick for the same pane in one frame: the pick keeps the keyboard (issue 1992)", async () => {
      if (skip()) return;
      const p = await page(
        `/agents?open=${sid.planner},${sid.coder}&layout=tabs`,
        true,
        true,
      );
      await eventually(async () =>
        p.evaluate(
          (ids) => {
            const heard = (window as unknown as { __heard: string[] }).__heard;
            return ids.every((id) => heard.includes(id));
          },
          [sid.planner, sid.coder].map((id) => id.slice(0, 8)),
        ),
      );
      await p.evaluate(`(async () => {
        const { focusTerm } = await import("/agents-layout.js");
        document.activeElement?.blur();
        focusTerm("${sid.coder}", false, { ifIdle: true });
        const b = document.querySelector('#agl button[data-id="${sid.coder}"]');
        b.focus();
        focusTerm("${sid.coder}");
      })()`);
      await eventually(async () =>
        (await typedInto(p, "k1")).includes("coder"),
      ).catch(async () => {
        throw new Error(
          `"k1" never reached coder's terminal (issue 1992). Where the keyboard went:\n${await keyboardTrail(p)}`,
        );
      });
      expect(await landedIn(p, "k2")).toEqual(["coder"]);
      await p.context().close();
    }, 60_000);

    it("an add (Shift-click) keeps the keyboard where it was", async () => {
      if (skip()) return;
      const p = await page(`/agents?layout=focus`);
      await p.click(row("planner"));
      await p.waitForSelector(`.pane[data-id="${sid.planner}"] .xterm-rows`);
      await eventually(async () =>
        (await typedInto(p, "a1")).includes("planner"),
      );
      await p.click(row("coder"), { modifiers: ["Shift"] });
      await p.waitForSelector(`.pane[data-id="${sid.coder}"] .xterm-rows`);
      await new Promise((r) => setTimeout(r, 300));
      expect(await landedIn(p, "a2")).toEqual(["planner"]);
      await p.click(row("coder"), { modifiers: ["Shift"] });
      await new Promise((r) => setTimeout(r, 300));
      expect(await landedIn(p, "a3")).toEqual(["planner"]);
      await p.context().close();
    }, 60_000);

    const elsewhereCases = [
      [
        "late",
        "a pick whose socket opens late doesn't take the keyboard once the person has gone elsewhere",
      ],
      [
        "queued",
        "a terminal focus already on its way is dropped when the person goes elsewhere before it lands",
      ],
    ] as const;
    const elsewhere = (["click", "Shift+Tab"] as const).flatMap((how) =>
      elsewhereCases.map(([when, name]) => [how, when, name] as const),
    );
    for (const [how, when, name] of elsewhere)
      it(`${name} (${how})`, async () => {
        if (skip()) return;
        const p = await page(`/agents?layout=focus`);
        const holdFocus = (on: boolean) =>
          p.evaluate(
            (v) =>
              (
                window as unknown as { __holdFocus: (on: boolean) => void }
              ).__holdFocus(v),
            on,
          );
        if (when === "queued")
          await p.context().addInitScript(() => {
            const raf = window.requestAnimationFrame.bind(window);
            const held: FrameRequestCallback[] = [];
            let hold = false;
            const w = window as unknown as {
              __holdFocus: (on: boolean) => void;
              __focusHeld: () => number;
            };
            w.__focusHeld = () => held.length;
            w.__holdFocus = (on) => {
              hold = on;
              if (!on) for (const f of held.splice(0)) raf(f);
            };
            window.requestAnimationFrame = (f) =>
              hold && /focusTerm/.test(new Error().stack ?? "")
                ? (held.push(f), 0)
                : raf(f);
          });
        await holdIo(p);
        await p.reload();
        await p.waitForSelector(row("planner"));
        await p.click(row("planner"));
        await p.waitForSelector(`.pane[data-id="${sid.planner}"] .xterm-rows`);
        if (when === "queued") {
          await holdFocus(true);
          await releaseIo(p);
          await p.waitForFunction(
            () =>
              (
                window as unknown as { __focusHeld: () => number }
              ).__focusHeld() > 0,
          );
        }
        if (how === "click")
          await p.locator("#agl").click({ position: { x: 4, y: 2 } });
        else await p.keyboard.press("Shift+Tab");
        if (when === "late") await releaseIo(p);
        else await holdFocus(false);
        await new Promise((r) => setTimeout(r, 500));
        expect(
          await p.evaluate(() => !!document.activeElement?.closest(".pane")),
        ).toBe(false);
        expect(await typedInto(p, "z1")).toEqual([]);
        await p.context().close();
      }, 60_000);

    for (const [where, url, width] of [
      ["at 375px (Tabs, one pane in sight)", "/agents?layout=focus", 375],
      ["in Tabs at 1440", "/agents?layout=tabs", 1440],
    ] as const)
      it(`an add ${where}: the added pane is in front, and the keyboard goes there`, async () => {
        if (skip()) return;
        const p = await page(url);
        await p.setViewportSize({ width, height: 800 });
        await p.click(row("planner"));
        await p.waitForSelector(`.pane[data-id="${sid.planner}"] .xterm-rows`);
        await eventually(async () =>
          (await typedInto(p, "n1")).includes("planner"),
        );
        await p.click(row("coder"), { modifiers: ["Shift"] });
        await p.waitForSelector(`.pane[data-id="${sid.coder}"] .xterm-rows`);
        await eventually(async () =>
          (await typedInto(p, "n2")).includes("coder"),
        );
        expect(await landedIn(p, "n3")).toEqual(["coder"]);
        await p.context().close();
      }, 60_000);

    it("a stopped agent's row never puts the keyboard in its ended pane, even after a pick whose socket is slow", async () => {
      if (skip()) return;
      const info = await host!.start({
        name: "acme-north:ender",
        cwd: s!.wsDir("north"),
        argv: ["sh"],
        env: {},
        cols: 80,
        rows: 24,
      });
      sid.ender = info.ref.id;
      pid.ender = s!.made.length - 1;
      s!.seed({
        id: "ender",
        persona: "builder",
        runtime: "den-claude",
        workspace: "north",
        session: { backend: "den-pty", id: info.ref.id },
        sessionName: "acme-north:ender",
        resumeToken: "6a0c2d1e-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
      });
      pty("ender").emit("ender done\r\n");
      pty("ender").exit(0);
      for (const slow of [false, true]) {
        const p = await page(`/agents?layout=focus`);
        if (slow) {
          await holdIo(p);
          await p.reload();
        }
        await p.waitForSelector(row("ender"));
        await p.click(row("planner"));
        await p.click(row("ender"));
        if (slow) await releaseIo(p, 300);
        await new Promise((r) => setTimeout(r, 600));
        expect(
          await p.evaluate(
            (id) => !!document.activeElement?.closest(`.pane[data-id="${id}"]`),
            sid.ender,
          ),
        ).toBe(false);
        await p.context().close();
      }
    }, 60_000);
  });

  it("D47: a den-claude pane says which services it reaches only through their API; a codex pane says it isn't held to it", async () => {
    if (skip()) return;
    const rules = path.join(s!.stateDir, "guardrails", "api-only.json");
    const tag = (p: Page, id: string) =>
      p.locator(`.pane[data-id="${sid[id]}"] .bar2 [data-api-only]`);
    let p = await page(`/agents?open=${sid.planner}&layout=focus`);
    await p.waitForSelector(`.pane[data-id="${sid.planner}"] .bar2 b`);
    expect(await tag(p, "planner").count()).toBe(0);
    await p.context().close();
    fs.mkdirSync(path.dirname(rules), { recursive: true });
    fs.writeFileSync(
      rules,
      JSON.stringify({ services: [{ name: "vault", project: "vault" }] }),
    );
    try {
      p = await page(`/agents?open=${sid.planner}&layout=focus`);
      await tag(p, "planner").waitFor({ timeout: 15_000 });
      expect(await tag(p, "planner").textContent()).toBe("API only: vault");
      expect(await tag(p, "planner").getAttribute("title")).toContain(
        "A guardrail, not a security boundary",
      );
      await p.context().close();
      p = await page(`/agents?open=${sid.coder}&layout=focus`);
      await tag(p, "coder").waitFor({ timeout: 15_000 });
      expect(await tag(p, "coder").textContent()).toBe(enText("ag.apiOnlyOff"));
      expect(await tag(p, "coder").getAttribute("data-api-only")).toBe("off");
      await p.context().close();
    } finally {
      fs.rmSync(rules, { force: true });
    }
  }, 60_000);

  it("D44: a running agent whose tools predate Hub's Connect says so, on its row and pane; Restart asks for it at its next idle", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=focus`);
    await p.route("**/api/sessions*", async (r) => {
      try {
        const res = await r.fetch();
        const body = (await res.json()) as {
          sessions: { agent?: string; mcpStale?: unknown }[];
        };
        for (const x of body.sessions)
          if (x.agent === "planner") x.mcpStale = { adds: ["hub"], drops: [] };
        await r.fulfill({ response: res, json: body });
      } catch {
        await r.abort().catch(() => undefined);
      }
    });
    const posted: { url: string; body: unknown }[] = [];
    await p.route("**/agents/planner/restart", (r) => {
      posted.push({
        url: new URL(r.request().url()).pathname,
        body: r.request().postDataJSON(),
      });
      return r.fulfill({
        status: 202,
        contentType: "application/json",
        body: '{"ok":true,"agent":"planner","pending":true}',
      });
    });
    await p.reload();
    const row = (id: string) => `#agl .agr[data-id="${sid[id]}"]`;
    const bar = `.pane[data-id="${sid.planner}"] .bar2`;
    await p.waitForSelector(`${bar} [data-mcp-stale="adds"]`, {
      timeout: 15_000,
    });
    expect(await p.textContent(`${bar} [data-mcp-stale]`)).toBe(
      enText("ag.mcp.adds"),
    );
    expect(await p.textContent(`${row("planner")} [data-mcp-stale]`)).toBe(
      enText("ag.mcp.adds"),
    );
    expect(await p.locator(`${row("coder")} [data-mcp-stale]`).count()).toBe(0);
    await p.click(`${bar} [data-act="tools-restart"]`);
    await p.waitForFunction(() =>
      /restarts at its next idle/.test(document.body.textContent ?? ""),
    );
    expect(posted).toEqual([
      {
        url: "/api/workspaces/north/agents/planner/restart",
        body: { when: "after-turn" },
      },
    ]);
    await p.context().close();
  }, 60_000);

  it("issue 749: a running agent whose Hub tools failed to load says so, with the error, on its row and pane; Restart asks for it at its next idle", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=focus`);
    const error =
      "listing Hub's tools failed (hub (500): Internal Server Error)";
    await p.route("**/api/sessions*", async (r) => {
      try {
        const res = await r.fetch();
        const body = (await res.json()) as {
          sessions: { agent?: string; mcpFailed?: unknown }[];
        };
        for (const x of body.sessions)
          if (x.agent === "planner")
            x.mcpFailed = [
              { server: "hub", error, at: new Date().toISOString() },
            ];
        await r.fulfill({ response: res, json: body });
      } catch {
        await r.abort().catch(() => undefined);
      }
    });
    const posted: unknown[] = [];
    await p.route("**/agents/planner/restart", (r) => {
      posted.push(r.request().postDataJSON());
      return r.fulfill({
        status: 202,
        contentType: "application/json",
        body: '{"ok":true,"agent":"planner","pending":true}',
      });
    });
    await p.reload();
    const row = (id: string) => `#agl .agr[data-id="${sid[id]}"]`;
    const bar = `.pane[data-id="${sid.planner}"] .bar2`;
    await p.waitForSelector(`${bar} [data-mcp-failed="hub"]`, {
      timeout: 15_000,
    });
    const words = await p.evaluate(() =>
      (
        window as unknown as { denShell: { t: (k: string) => string } }
      ).denShell.t("ag.mcp.failed"),
    );
    expect(await p.textContent(`${bar} [data-mcp-failed]`)).toBe(words);
    expect(
      await p.getAttribute(`${row("planner")} [data-mcp-failed]`, "title"),
    ).toContain(error);
    expect(await p.locator(`${row("coder")} [data-mcp-failed]`).count()).toBe(
      0,
    );
    await p.click(`${bar} [data-act="tools-restart"]`);
    await p.waitForFunction(() =>
      /restarts at its next idle/.test(document.body.textContent ?? ""),
    );
    expect(posted).toEqual([{ when: "after-turn" }]);
    await p.context().close();
  }, 60_000);

  it("issue 1223: a running agent whose Den tools are an older Den's says so, on its row and pane, each with Restart; the row's asks for it at its next idle", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=focus`);
    await p.route("**/api/sessions*", async (r) => {
      try {
        const res = await r.fetch();
        const body = (await res.json()) as {
          sessions: { agent?: string; mcpStale?: unknown }[];
        };
        for (const x of body.sessions)
          if (x.agent === "planner")
            x.mcpStale = {
              adds: [],
              drops: [],
              den: { from: "0.0.1-old", to: "0.0.2-new" },
            };
        await r.fulfill({ response: res, json: body });
      } catch {
        await r.abort().catch(() => undefined);
      }
    });
    await p.route("**/agents/planner/restart", (r) =>
      r.fulfill({
        status: 202,
        contentType: "application/json",
        body: '{"ok":true,"agent":"planner","pending":true}',
      }),
    );
    await p.reload();
    const st = (id: string) => `#agl .agst:has(.agr[data-id="${sid[id]}"])`;
    const bar = `.pane[data-id="${sid.planner}"] .bar2`;
    await p.waitForSelector(`${bar} [data-mcp-stale="den"]`, {
      timeout: 15_000,
    });
    const tag = await p.evaluate(() =>
      (
        window as unknown as {
          denShell: { t: (k: string, v: object) => string };
        }
      ).denShell.t("ag.mcp.den", { from: "0.0.1-old", to: "0.0.2-new" }),
    );
    expect(await p.textContent(`${bar} [data-mcp-stale="den"]`)).toBe(tag);
    expect(await p.textContent(`${st("planner")} [data-mcp-stale="den"]`)).toBe(
      tag,
    );
    expect(await p.locator(`${bar} [data-act="tools-restart"]`).count()).toBe(
      1,
    );
    expect(
      await p.locator(`${st("coder")} [data-act="tools-restart"]`).count(),
    ).toBe(0);
    const sent = p.waitForRequest((q) =>
      q.url().endsWith("/agents/planner/restart"),
    );
    await p.click(`${st("planner")} [data-act="tools-restart"]`);
    expect((await sent).postDataJSON()).toEqual({ when: "after-turn" });
    await p.waitForFunction(() =>
      /restarts at its next idle/.test(document.body.textContent ?? ""),
    );
    await p.context().close();
  }, 60_000);

  it("PR 1819: Restart all for tools stays disabled with its progress, and after a reload too", async () => {
    if (skip()) return;
    const p = await page(`/agents`);
    await p.route("**/api/sessions*", async (r) => {
      try {
        const res = await r.fetch();
        const body = (await res.json()) as {
          sessions: { agent?: string; mcpStale?: unknown }[];
        };
        for (const x of body.sessions)
          if (x.agent === "planner" || x.agent === "coder")
            x.mcpStale = {
              adds: [],
              drops: [],
              den: { from: "0.0.1-old", to: "0.0.2-new" },
            };
        await r.fulfill({ response: res, json: body });
      } catch {
        await r.abort().catch(() => undefined);
      }
    });
    let run: { total: number; done: number } | null = null;
    const rows = () =>
      ["planner", "coder"].map((id) => ({
        id,
        workspace: "north",
        state: "turn",
      }));
    await p.route("**/api/agents/restart-status*", (r) =>
      r.fulfill({
        contentType: "application/json",
        json: { agents: run ? rows() : [], run },
      }),
    );
    let posts = 0;
    await p.route("**/api/agents/restart-stale", (r) => {
      posts++;
      run = { total: 2, done: 0 };
      return r.fulfill({
        status: 202,
        contentType: "application/json",
        json: { ok: true, pending: rows(), agents: rows(), run },
      });
    });
    await p.reload();
    const btn = `[data-note="tools-stale"] [data-act="tools-restart-all"]`;
    await p.waitForSelector(`${btn}:not([disabled])`, { timeout: 15_000 });
    const busy = (done: number) =>
      p.evaluate(
        (d) =>
          (
            window as unknown as {
              denShell: { t: (k: string, v: object) => string };
            }
          ).denShell.t("rs.barBusy", { done: d, total: 2 }),
        done,
      );
    await p.click(btn);
    await p.waitForSelector(`${btn}[disabled][aria-busy="true"]`);
    expect((await p.textContent(btn))?.trim()).toBe(await busy(0));
    expect(posts).toBe(1);
    run = { total: 2, done: 1 };
    await p.reload();
    await p.waitForSelector(`${btn}[disabled][aria-busy="true"]`, {
      timeout: 15_000,
    });
    expect((await p.textContent(btn))?.trim()).toBe(await busy(1));
    await p.click(btn, { force: true }).catch(() => undefined);
    expect(posts).toBe(1);
    await p.context().close();
  }, 60_000);

  const JOB_CMD = "npm run dev";
  it("issue 1407: a stale agent with a background job: its row names the job, with Restart now (ends the job)", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=focus`);
    await p.route("**/api/sessions*", async (r) => {
      try {
        const res = await r.fetch();
        const body = (await res.json()) as {
          sessions: { agent?: string; mcpStale?: unknown }[];
        };
        for (const x of body.sessions)
          if (x.agent === "planner")
            x.mcpStale = {
              adds: [],
              drops: [],
              den: { from: "0.0.1-old", to: "0.0.2-new" },
            };
        await r.fulfill({ response: res, json: body });
      } catch {
        await r.abort().catch(() => undefined);
      }
    });
    const posted: unknown[] = [];
    await p.route("**/agents/planner/restart", (r) => {
      const body = r.request().postDataJSON() as { when: string };
      posted.push(body);
      return body.when === "now"
        ? r.fulfill({
            contentType: "application/json",
            body: '{"ok":true,"agent":"planner"}',
          })
        : r.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              error:
                "agent planner: a background job it started is still running (npm run dev, 12 min). Restart now ends the job.",
              code: "job_running",
              job: { command: JOB_CMD, minutes: 12 },
            }),
          });
    });
    await p.reload();
    const st = (id: string) => `#agl .agst:has(.agr[data-id="${sid[id]}"])`;
    await p.waitForSelector(`${st("planner")} [data-act="tools-restart"]`);
    await p.click(`${st("planner")} [data-act="tools-restart"]`);
    const line = `${st("planner")} [data-rs-agent="planner"]`;
    await p.waitForSelector(line);
    expect(await p.getAttribute(line, "data-rs-state")).toBe("job");
    expect(await p.textContent(`${line} [data-rs-line]`)).toContain(JOB_CMD);
    expect(
      await p.locator(`${st("planner")} [data-act="tools-restart"]`).count(),
    ).toBe(0);
    expect(await p.locator(`${line} [data-rs-now]`).count()).toBe(1);
    await p.click(`${line} [data-rs-now]`);
    await p.waitForFunction(() => {
      const b = document.querySelector('[data-rs-agent="planner"]');
      return !b || b.getAttribute("data-rs-state") === "done";
    });
    expect(posted).toEqual([{ when: "after-turn" }, { when: "now" }]);
    await p.context().close();
    for (let i = errors.length - 1; i >= 0; i--)
      if (/status of 409 \(Conflict\)/.test(errors[i])) errors.splice(i, 1);
  }, 60_000);

  it("MODE-3: a row and its pane say the mode; a mismatch says both and has Restart to apply, one click, now", async () => {
    if (skip()) return;
    const p = await page(`/agents?open=${sid.planner}&layout=focus`);
    await p.route("**/api/sessions*", async (r) => {
      try {
        const res = await r.fetch();
        const body = (await res.json()) as {
          sessions: { agent?: string; mode?: string; modeRunning?: string }[];
        };
        for (const x of body.sessions) {
          if (x.agent === "planner") {
            x.mode = "auto";
            x.modeRunning = "ask";
          }
          if (x.agent === "coder") {
            x.mode = "edits";
            x.modeRunning = "edits";
            (x as { modeSource?: string }).modeSource = "persona";
          }
        }
        await r.fulfill({ response: res, json: body });
      } catch {
        await r.abort().catch(() => undefined);
      }
    });
    const posted: { url: string; body: unknown }[] = [];
    await p.route("**/agents/planner/restart", (r) => {
      posted.push({
        url: new URL(r.request().url()).pathname,
        body: r.request().postDataJSON(),
      });
      return r.fulfill({
        status: 200,
        contentType: "application/json",
        body: '{"ok":true,"agent":{"id":"planner"}}',
      });
    });
    await p.reload();
    const row = (id: string) => `#agl .agr[data-id="${sid[id]}"]`;
    const bar = `.pane[data-id="${sid.planner}"] .bar2`;
    await p.waitForSelector(`${bar} [data-mode-drift="auto"]`, {
      timeout: 15_000,
    });
    expect(await p.textContent(`${bar} [data-mode-drift]`)).toBe(
      "Set to Auto. Runs as Ask until restarted.",
    );
    expect(await p.textContent(`${bar} [data-act="mode-apply"]`)).toBe(
      enText("ag.mode.apply"),
    );
    expect(await p.locator(`${row("planner")} [data-mode-drift]`).count()).toBe(
      0,
    );
    expect(
      await p
        .locator(
          `#agl .agst[data-agent="planner"] .agacts [data-act="mode-apply"]`,
        )
        .count(),
    ).toBe(1);
    expect(await p.getAttribute(row("coder"), "data-tip-mode")).toBe("edits");
    expect(await p.getAttribute(row("coder"), "data-tip-source")).toBe(
      "persona",
    );
    expect(
      await p
        .locator(`#agl [data-agent="coder"] [data-act="mode-apply"]`)
        .count(),
    ).toBe(0);
    await p.click(`${bar} [data-act="mode-apply"]`);
    await p.waitForFunction(() =>
      /restarts on the same conversation, in Auto/.test(
        document.body.textContent ?? "",
      ),
    );
    expect(posted).toEqual([
      {
        url: "/api/workspaces/north/agents/planner/restart",
        body: { when: "now" },
      },
    ]);
    await p.context().close();
  }, 60_000);

  it("raised no page errors", () => {
    if (skip()) return;
    expect(errors).toEqual([]);
  });
});
