import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { enCatalog } from "./helpers/en-catalog.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
let latest = "";
const SHOTS = process.env.DEN_2878_SHOTS;
const BAR = '[data-note="tools-stale"]';
const ALL = `${BAR} [data-act="tools-restart-all"]`;
const NAMES = ["ana", "bo"];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  for (const id of NAMES) {
    const info = await host.start({
      name: `acme-north:${id}`,
      cwd: s.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    s.seed({
      id,
      persona: "planner",
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-north:${id}`,
    });
  }
  host.close();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function spyToasts(p: Page): Promise<void> {
  await p.evaluate(() => {
    const w = window as unknown as {
      __toasts: string[];
      denShell: { toast: (x: string) => void };
    };
    w.__toasts = [];
    const was = w.denShell.toast.bind(w.denShell);
    w.denShell.toast = (x: string) => {
      w.__toasts.push(String(x));
      was(x);
    };
  });
}

const toastsOf = (p: Page): Promise<string[]> =>
  p.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);

interface Stub {
  queued?: string[];
  working?: string[];
  noActivity?: string[];
  stopping?: string[];
  statusDelayMs?: number;
  queueOnPress?: string[];
  status?: Record<string, unknown>;
  stale?: Record<string, unknown>;
}

const followed = new WeakMap<Page, Promise<void>>();

async function open(
  width: number,
  stub: Stub,
  scheme: "light" | "dark" = "light",
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      globalThis.localStorage?.setItem(k, v);
  }, latest);
  const p = await ctx.newPage();
  await p.route("**/api/sessions*", async (r) => {
    try {
      const res = await r.fetch();
      const body = (await res.json()) as {
        sessions: {
          agent?: string;
          mcpStale?: unknown;
          restartQueued?: true;
          state?: string;
        }[];
      };
      for (const x of body.sessions)
        if (x.agent && NAMES.includes(x.agent)) {
          x.mcpStale = {
            adds: [],
            drops: [],
            den: { from: "0.0.1-old", to: "0.0.2-new" },
          };
          if (stub.queued?.includes(x.agent)) x.restartQueued = true;
          if (stub.stopping?.includes(x.agent)) {
            (x as { state?: string }).state = "stopping";
            delete x.mcpStale;
          }
          if (!stub.noActivity?.includes(x.agent))
            (x as { activity?: string }).activity = stub.working?.includes(
              x.agent,
            )
              ? "working"
              : "idle";
        }
      await r.fulfill({ response: res, json: body });
    } catch {
      await r.abort().catch(() => undefined);
    }
  });
  await p.route("**/api/agents/restart-status*", async (r) => {
    if (stub.statusDelayMs)
      await new Promise((x) => setTimeout(x, stub.statusDelayMs));
    await r.fulfill({
      contentType: "application/json",
      json: stub.status ?? { agents: [], run: null },
    });
  });
  if (stub.stale)
    await p.route("**/api/agents/restart-stale", (r) => {
      stub.queued = [...(stub.queued ?? []), ...(stub.queueOnPress ?? [])];
      return r.fulfill({
        status: 202,
        contentType: "application/json",
        json: stub.stale,
      });
    });
  followed.set(
    p,
    new Promise<void>((done) => {
      let polls = 0;
      p.on("response", (r) => {
        const u = r.url();
        if (u.includes("/api/agents/restart-status")) polls++;
        else if (polls >= 2 && u.includes("/api/sessions")) done();
      });
    }),
  );
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForSelector('#agl [data-id][data-kind="agent"]', {
    state: "attached",
    timeout: 20_000,
  });
  return p;
}

const rowsOf = (state: string) =>
  NAMES.map((id) => ({ id, workspace: "north", state }));

async function shot(p: Page, name: string, width: number, whole = false) {
  if (!SHOTS) return;
  if (whole) {
    await p.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`) });
    return;
  }
  await p.locator(BAR).screenshot({
    path: path.join(SHOTS, `${name}-${width}.png`),
  });
}

describe.each([1280, 390])("issue 2878, Agents page at %i px", (width) => {
  it.each(["light", "dark"] as const)(
    "pressing Restart all when Den already queued every agent gives a visible answer (%s)",
    async (scheme) => {
      if (!browser) return;
      const p = await open(
        width,
        {
          stale: {
            ok: true,
            pending: [],
            already: rowsOf("turn"),
            agents: [],
            run: { total: 2, done: 0 },
          },
        },
        scheme,
      );
      await p.waitForSelector(`${ALL}:not([disabled])`, { timeout: 15_000 });
      await p.click(ALL);
      for (const id of NAMES) {
        const line = `[data-rs-agent="${id}"]`;
        await p.waitForSelector(line, { timeout: 10_000 });
        expect(await p.getAttribute(line, "data-rs-state")).toBe("turn");
      }
      await shot(p, `queued-pressed-${scheme}`, width, true);
      await p.context().close();
    },
    60_000,
  );

  it("a page opened while Den restarts the agents says so in place of the offer", async () => {
    if (!browser) return;
    const p = await open(width, {
      queued: NAMES,
      status: { agents: rowsOf("turn"), run: { total: 2, done: 0 } },
    });
    await p.waitForSelector(`${BAR}[data-restart-run]`, { timeout: 15_000 });
    expect(await p.locator(ALL).count()).toBe(0);
    expect(await p.locator('[data-act="tools-restart"]').count()).toBe(0);
    const bar = (await p.evaluate(`import("/agents-rows.js").then((m) => {
      const row = {
        kind: "agent",
        agent: "ana",
        workspace: "north",
        state: "running",
        restartQueued: true,
        mcpStale: { adds: [], drops: [], den: { from: "0.0.1", to: "0.0.2" } },
      };
      return {
        queued: m.mcpStaleTag(row, true),
        free: m.mcpStaleTag({ ...row, restartQueued: undefined }, true),
      };
    })`)) as { queued: string; free: string };
    expect(bar.queued.includes('data-act="tools-restart"')).toBe(false);
    expect(bar.queued.includes("data-mcp-stale")).toBe(true);
    expect(bar.free.includes('data-act="tools-restart"')).toBe(true);
    await shot(p, "queued", width);
    await p.context().close();
  }, 60_000);

  it("while Den waits for the load to drop, the notice says so with how many are left", async () => {
    if (!browser) return;
    const p = await open(width, {
      queued: NAMES,
      status: {
        agents: rowsOf("turn"),
        run: { total: 2, done: 0 },
        wait: { why: "load", n: 2 },
      },
    });
    await p.waitForSelector(`${BAR}[data-restart-wait="load"]`, {
      timeout: 15_000,
    });
    expect(await p.getAttribute(BAR, "data-restart-left")).toBe("2");
    expect(await p.locator(ALL).count()).toBe(0);
    await shot(p, "paused-load", width);
    await p.context().close();
  }, 60_000);

  it.each(["light", "dark"] as const)(
    "an agent Den refused keeps its own Restart now choice, with a gap before it; a queued one doesn't get one (%s)",
    async (scheme) => {
      if (!browser) return;
      const p = await open(
        width,
        {
          queueOnPress: ["bo"],
          stale: {
            ok: true,
            pending: [],
            already: [{ id: "bo", workspace: "north", state: "turn" }],
            agents: [
              {
                id: "ana",
                workspace: "north",
                state: "job",
                job: { command: "npm run dev", minutes: 12 },
              },
            ],
            run: null,
          },
        },
        scheme,
      );
      await p.waitForSelector(`${ALL}:not([disabled])`, { timeout: 15_000 });
      await p.click(ALL);
      await p.waitForSelector('[data-rs-agent="ana"][data-rs-state="job"]');
      await p.waitForSelector(ALL, { state: "detached", timeout: 10_000 });
      const now = p.locator('[data-rs-agent="ana"] [data-rs-now]');
      expect(await now.count()).toBe(1);
      const gap = await now.evaluate((e) =>
        parseFloat(getComputedStyle(e).marginLeft),
      );
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(
        await p.locator('[data-rs-agent="bo"] [data-rs-now]').count(),
      ).toBe(0);
      await shot(p, `refused-${scheme}`, width, true);
      await p.context().close();
    },
    60_000,
  );

  it.each(["light", "dark"] as const)(
    "an idle queued agent says it waits its turn, a working one that its turn ends first (%s)",
    async (scheme) => {
      if (!browser) return;
      const p = await open(
        width,
        {
          working: ["bo"],
          noActivity: ["ana"],
          queueOnPress: NAMES,
          stale: {
            ok: true,
            pending: [],
            already: [
              { id: "ana", workspace: "north", state: "now" },
              { id: "bo", workspace: "north", state: "turn" },
            ],
            agents: [],
            run: { total: 2, done: 0 },
          },
        },
        scheme,
      );
      await p.waitForSelector(`${ALL}:not([disabled])`, { timeout: 15_000 });
      await spyToasts(p);
      await p.click(ALL);
      await p.waitForSelector(`${BAR}[data-restart-run]`, { timeout: 10_000 });
      expect(await toastsOf(p)).toEqual([]);
      await p.waitForSelector('[data-rs-agent="ana"][data-rs-wait="idle"]', {
        timeout: 10_000,
      });
      await p.waitForSelector('[data-rs-agent="bo"][data-rs-wait="working"]', {
        timeout: 10_000,
      });
      await shot(p, `idle-working-${scheme}`, width, true);
      await p.context().close();
    },
    60_000,
  );

  it("a page that is already open shows Den's restart when it begins, with no press, and the load notice clears by itself", async () => {
    if (!browser) return;
    const stub: Stub = {};
    const p = await open(width, stub);
    await p.waitForSelector(ALL, { timeout: 15_000 });
    stub.queued = NAMES;
    stub.status = {
      agents: rowsOf("turn"),
      run: { total: 2, done: 0 },
      wait: { why: "load", n: 2 },
    };
    await p.waitForSelector(`${BAR}[data-restart-wait="load"]`, {
      timeout: 30_000,
    });
    stub.status = { agents: [], run: null, wait: null };
    stub.queued = [];
    await p.waitForSelector(`${BAR}[data-restart-wait]`, {
      state: "detached",
      timeout: 30_000,
    });
    await p.context().close();
  }, 90_000);

  it("when no agent needs a restart the press says so in a toast, once; when Den is restarting them the bar says it and no toast repeats it", async () => {
    if (!browser) return;
    const p = await open(width, {
      stale: { ok: true, pending: [], already: [], agents: [], run: null },
    });
    await p.waitForSelector(`${ALL}:not([disabled])`, { timeout: 15_000 });
    await spyToasts(p);
    await p.click(ALL);
    await p.waitForFunction(
      () => (window as unknown as { __toasts: string[] }).__toasts.length > 0,
      null,
      { timeout: 10_000 },
    );
    const said = await toastsOf(p);
    expect(said.length).toBe(1);
    expect(said[0]).toBe(enCatalog()["rs.none"]);
    await p.context().close();
  }, 60_000);

  it("an agent Den is stopping for its restart keeps its row line, with no stale tag left", async () => {
    if (!browser) return;
    const p = await open(width, {
      queued: NAMES,
      stopping: ["bo"],
      status: { agents: rowsOf("now"), run: { total: 2, done: 0 } },
    });
    await p.waitForSelector(`${BAR}[data-restart-run]`, { timeout: 15_000 });
    await followed.get(p);
    await p.waitForSelector('[data-rs-agent="bo"][data-rs-state="now"]', {
      timeout: 10_000,
    });
    expect(
      (await p.textContent('[data-rs-agent="bo"] [data-rs-line]')) ?? "",
    ).toBe(enCatalog()["rs.now"]?.replace("{id}", "bo"));
    expect(
      await p
        .locator('[data-rs-agent="bo"] [data-act="tools-restart"]')
        .count(),
    ).toBe(0);
    await p.context().close();
  }, 60_000);

  it("a page opened after the press still shows the refused agent's job line and Restart now, and the bar says how many wait on a job", async () => {
    if (!browser) return;
    const p = await open(width, {
      queued: ["bo"],
      status: {
        agents: [
          {
            id: "ana",
            workspace: "north",
            state: "job",
            job: { command: "npm run dev", minutes: 12 },
          },
          { id: "bo", workspace: "north", state: "turn" },
        ],
        run: { total: 1, done: 0 },
      },
    });
    await p.waitForSelector('[data-rs-agent="ana"][data-rs-state="job"]', {
      timeout: 15_000,
    });
    expect(await p.locator('[data-rs-agent="ana"] [data-rs-now]').count()).toBe(
      1,
    );
    const note = await p.textContent(`${BAR}[data-restart-run]`);
    const want = enCatalog()["rs.barJob"] ?? "";
    expect(note).toBe(
      want.replace("{done}", "0").replace("{total}", "1").replace("{n}", "1"),
    );
    await p.context().close();
  }, 60_000);

  it("a queued agent that is idle by its badge, with no activity in the list, says it waits its turn", async () => {
    if (!browser) return;
    const p = await open(width, {
      queued: ["ana"],
      noActivity: ["ana"],
      status: {
        agents: [{ id: "ana", workspace: "north", state: "turn" }],
        run: { total: 1, done: 0 },
      },
    });
    await followed.get(p);
    await p.waitForSelector('[data-rs-agent="ana"][data-rs-wait="idle"]', {
      timeout: 15_000,
    });
    await p.context().close();
  }, 60_000);

  it("a queued idle agent whose server state is now says it waits its turn, not that it restarts now", async () => {
    if (!browser) return;
    const p = await open(width, {
      queued: ["ana"],
      status: {
        agents: [{ id: "ana", workspace: "north", state: "now" }],
        run: { total: 1, done: 0 },
      },
    });
    await followed.get(p);
    await p.waitForSelector(
      '[data-rs-agent="ana"][data-rs-state="turn"][data-rs-wait="idle"]',
      { timeout: 15_000 },
    );
    await p.context().close();
  }, 60_000);

  it("a press while Den waits for the load shows the load notice at once, before any status poll", async () => {
    if (!browser) return;
    const stub: Stub = {
      queueOnPress: NAMES,
      stale: {
        ok: true,
        pending: [],
        already: [],
        agents: rowsOf("turn"),
        run: { total: 2, done: 0 },
        wait: { why: "load", n: 2 },
      },
    };
    const p = await open(width, stub);
    await p.waitForSelector(`${ALL}:not([disabled])`, { timeout: 15_000 });
    stub.statusDelayMs = 20_000;
    await p.click(ALL);
    await p.waitForSelector(`${BAR}[data-restart-wait="load"]`, {
      timeout: 5_000,
    });
    expect(await p.getAttribute(BAR, "data-restart-left")).toBe("2");
    await p.context().close();
  }, 60_000);
});
