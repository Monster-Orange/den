import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { trimWhat } from "../../../src/shared/agents/guardrails/attention-hook.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

const ENGINES = ["chromium", "webkit"] as const;
type Engine = (typeof ENGINES)[number];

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
  s.seed({
    id: "rested",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    resumeToken: "rest302",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [...browsers.values()], servers: [s] });
});

const CONVERSATION = {
  supported: true,
  older: null,
  items: [{ id: "0.0", kind: "text", text: "Delivery is first now." }],
};

type Waiting = { why: string; what?: string } | null;

async function open(
  engine: Engine,
  state: { waiting: Waiting },
  prepare: (p: Page) => Promise<void> = async () => {},
) {
  const ctx = await browsers.get(engine)!.newContext({
    viewport: { width: 390, height: 664 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  await ctx.route(/\/agents\/scout\/conversation/, (r) =>
    r.fulfill({ json: CONVERSATION }),
  );
  await ctx.route(/\/api\/sessions(\?|$)/, async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as {
      sessions: Record<string, unknown>[];
    };
    for (const row of body.sessions)
      if (row.agent === "scout")
        Object.assign(row, {
          waiting: !!state.waiting,
          waitingWhy: state.waiting?.why ?? "",
          attnWhat: state.waiting?.what ?? "",
        });
    await route.fulfill({ response: res, json: body });
  });
  const p = await ctx.newPage();
  const waiting = new Map<string, () => void>();
  p.on("websocket", (ws) =>
    ws.on("framesent", (f) => waiting.get(f.payload.toString())?.()),
  );
  const framed = (text: string) =>
    new Promise<void>((done) => waiting.set(text, done));
  await prepare(p);
  await p.goto(`${s.base}/agents`);
  await p.locator(`#agl [data-id="${sid}"]`).tap();
  await p.locator(`[data-id="${sid}"] form textarea`).waitFor();
  return { p, framed };
}

const pane = () => `section[data-id="${sid}"]`;
const card = (p: Page, kind: string) =>
  p.locator(`${pane()} [data-agcard="card"][data-kind="${kind}"]`);

const above = (p: Page) =>
  p.evaluate((sel) => {
    const el = document.querySelector(sel)!;
    const c = el.querySelector('[data-agcard="card"]')!;
    const box = el.querySelector("form textarea")!;
    return {
      above:
        c.getBoundingClientRect().bottom <= box.getBoundingClientRect().top,
      small: [...c.querySelectorAll("button")].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width < 44 || r.height < 44;
      }).length,
      sideways: document.scrollingElement!.scrollWidth > window.innerWidth,
    };
  }, pane());

const held = (id: string, agent: string) => ({
  id,
  agent,
  action: "agent_create",
  summary: `summary-${id}`,
  note: `note-${id}`,
  state: "pending",
  requestedAt: "2026-11-01T10:00:00.000Z",
  expiresAt: "2027-11-01T10:00:00.000Z",
});

describe.each(ENGINES)("issue 302: a request above the box: %s", (engine) => {
  const contexts: Page[] = [];
  afterAll(() =>
    closeBrowserSuite({ contexts: contexts.map((p) => p.context()) }),
  );

  it("answers a request Den holds for this agent only, with Allow", async () => {
    if (!browsers.size) return;
    const state = { waiting: { why: "approval" } as Waiting };
    const { p } = await open(engine, state);
    contexts.push(p);
    const decided: unknown[] = [];
    await p.context().route(/\/api\/approvals/, (r) => {
      const req = r.request();
      if (req.method() !== "POST")
        return r.fulfill({
          json: {
            ok: true,
            pending: [held("other", "builder"), held("mine", "scout")],
          },
        });
      decided.push([new URL(req.url()).pathname, req.postDataJSON()]);
      state.waiting = null;
      return r.fulfill({ json: { ok: true, result: { ok: true } } });
    });
    await card(p, "held").waitFor();
    expect(await p.locator(`${pane()} [data-agcard="card"]`).count()).toBe(1);
    expect(await card(p, "held").getAttribute("data-ap")).toBe("mine");
    expect(await card(p, "held").textContent()).toContain("summary-mine");
    expect(await above(p)).toEqual({ above: true, small: 0, sideways: false });
    const drawn = await card(p, "held").evaluate((el) => {
      const deny = el.querySelector('[data-agcard="deny"]')!;
      const allow = el.querySelector('[data-agcard="allow"]')!;
      const [d, a] = [deny, allow].map((b) => b.getBoundingClientRect());
      const probe = document.createElement("i");
      probe.style.color = "var(--bad)";
      el.append(probe);
      const bad = getComputedStyle(probe).color;
      probe.remove();
      return {
        level: Math.abs(d.top - a.top) <= 1,
        equal: Math.abs(d.width - a.width) <= 1,
        tall: Math.min(d.height, a.height) >= 52,
        denyFirst: d.right <= a.left,
        full: a.right - d.left >= el.clientWidth - 28,
        red: getComputedStyle(deny).color === bad,
      };
    });
    expect(drawn).toEqual({
      level: true,
      equal: true,
      tall: true,
      denyFirst: true,
      full: true,
      red: true,
    });
    await card(p, "held").locator('[data-agcard="allow"]').tap();
    await card(p, "held").waitFor({ state: "detached" });
    expect(decided).toEqual([
      ["/api/approvals/mine/decide", { decision: "allow" }],
    ]);
  }, 90_000);

  it("opens the terminal with a row of keys for a request only the terminal can answer", async () => {
    if (!browsers.size) return;
    const state = { waiting: { why: "permission", what: "Bash" } as Waiting };
    const { p, framed } = await open(engine, state);
    contexts.push(p);
    const c = card(p, "terminal");
    await c.waitFor();
    expect(await c.getAttribute("data-tool")).toBe("Bash");
    expect(await c.locator('[data-agcard="allow"]').count()).toBe(0);
    expect(await above(p)).toEqual({ above: true, small: 0, sideways: false });
    await c.locator('[data-agcard="answer"]').tap();
    const keys = p.locator(`${pane()} [data-agcard="keys"] button`);
    expect(
      await keys.evaluateAll((all) =>
        all.map((b) => b.getAttribute("data-key")),
      ),
    ).toEqual(["1", "2", "3", "up", "down", "esc", "enter"]);
    expect(await p.locator(`${pane()}[data-reading]`).count()).toBe(0);
    expect(
      await keys.evaluateAll((all) =>
        all.every((b) => {
          const r = b.getBoundingClientRect();
          return r.width >= 44 && r.height >= 44;
        }),
      ),
    ).toBe(true);
    const two = framed("2");
    await p.locator(`${pane()} [data-agcard="keys"] [data-key="2"]`).tap();
    await two;
    state.waiting = null;
    await c.waitFor({ state: "detached" });
    expect(await p.locator(`${pane()} [data-agcard="keys"]`).count()).toBe(0);
  }, 90_000);

  it("keeps the card's keys off until the terminal can take them, so no tap is lost", async () => {
    if (!browsers.size) return;
    const state = { waiting: { why: "permission", what: "Bash" } as Waiting };
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    let arrived = () => {};
    const two = new Promise<void>((done) => (arrived = done));
    const { p } = await open(engine, state, async (page) => {
      await page.routeWebSocket(/\/io(\?|$)/, async (ws) => {
        await held;
        const server = ws.connectToServer();
        ws.onMessage((m) => {
          if (m.toString() === "2") arrived();
          server.send(m);
        });
      });
    });
    contexts.push(p);
    const keys = p.locator(`${pane()} [data-agcard="keys"] button`);
    const off = () =>
      keys.evaluateAll((all) =>
        all.map((b) => (b as HTMLButtonElement).disabled),
      );
    try {
      await card(p, "terminal").locator('[data-agcard="answer"]').tap();
      await p
        .locator(`${pane()} [data-agcard="keys"] [data-key="1"]`)
        .waitFor();
      await p.locator(`${pane()} [data-term] textarea`).waitFor({
        state: "attached",
      });
      expect(await off()).toEqual(Array(7).fill(true));
    } finally {
      release();
    }
    const key = p.locator(`${pane()} [data-agcard="keys"] [data-key="2"]`);
    await key.and(p.locator(":enabled")).waitFor();
    expect(await off()).toEqual(Array(7).fill(false));
    await key.tap();
    await two;
  }, 90_000);

  it("ends a cut question with an ellipsis, never as if it were whole", async () => {
    if (!browsers.size) return;
    const state = {
      waiting: { why: "asked", what: trimWhat("word ".repeat(60)) } as Waiting,
    };
    const { p } = await open(engine, state);
    contexts.push(p);
    const title = card(p, "question").locator("b");
    await title.waitFor();
    expect((await title.textContent())!.endsWith("\u2026")).toBe(true);
  }, 90_000);

  it("says a question's choices are in the terminal", async () => {
    if (!browsers.size) return;
    const state = {
      waiting: { why: "asked", what: "which-page" } as Waiting,
    };
    const { p } = await open(engine, state);
    contexts.push(p);
    const c = card(p, "question");
    await c.waitFor();
    expect(await c.textContent()).toContain("which-page");
    expect(await c.locator('[data-agcard="answer"]').count()).toBe(1);
  }, 90_000);
});

describe.each(ENGINES)("issue 302: a stopped agent: %s", (engine) => {
  let p: Page;
  afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

  it("opens as its conversation, says messages wait, and offers Resume", async () => {
    if (!browsers.size) return;
    const ctx = await browsers.get(engine)!.newContext({
      viewport: { width: 390, height: 664 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    await signIn(ctx, s.stateDir, s.base);
    await seeWhatsNew(ctx, s.base);
    await ctx.route(/\/agents\/rested\/conversation/, (r) =>
      r.fulfill({
        json: {
          ...CONVERSATION,
          items: [
            {
              id: "0.0",
              kind: "incoming",
              from: { kind: "den" },
              text: "Den relaunched you from the handoff.",
            },
            { id: "10.0", kind: "text", text: "I have read the handoff." },
          ],
          freshAt: Date.parse("2026-11-01T14:02:00.000Z"),
          handoff: true,
        },
      }),
    );
    const resumed: string[] = [];
    await ctx.route(/\/agents\/rested\/resume/, (r) => {
      resumed.push(r.request().method());
      return r.fulfill({ json: { ok: true, agent: {} } });
    });
    p = await ctx.newPage();
    await p.goto(`${s.base}/agents`);
    await p.locator("#agl [data-stopped] [data-details]").tap();
    const stopped = p.locator('[data-agcard="card"][data-kind="stopped"]');
    await stopped.waitFor();
    await p.locator('[data-agread="said"]').waitFor();
    expect(await p.locator('[data-agread="said"]').count()).toBe(1);
    expect(await p.locator('[data-agread="fresh"]').count()).toBe(1);
    expect(
      await p.locator('details[data-agread="handoff"]:not([open])').count(),
    ).toBe(1);
    expect(await p.locator("section[data-id] form textarea").count()).toBe(1);
    const resume = stopped.locator('[data-agcard="resume"]');
    const size = (await resume.boundingBox())!;
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
    expect(resumed).toEqual([]);
    await Promise.all([p.waitForRequest(/\/resume$/), resume.tap()]);
    expect(resumed).toEqual(["POST"]);
  }, 90_000);

  it("keeps Details reachable from the list's menu and from the header's", async () => {
    if (!browsers.size) return;
    const details = async (opener: string) => {
      await p.locator(opener).tap();
      await p.getByRole("menuitem", { name: "Details" }).tap();
      await p.getByRole("dialog").waitFor();
      expect(await p.getByRole("dialog").count()).toBe(1);
      await p.touchscreen.tap(10, 10);
      await p.getByRole("dialog").waitFor({ state: "detached" });
    };
    await p.goto(`${s.base}/agents`);
    await p.locator("#agl [data-stopped] [data-details]").waitFor();
    await details('#agl [data-stopped] [data-act="row-more"]');
    await p.locator("#agl [data-stopped] [data-details]").tap();
    await details('section[data-id] [data-pane-bar] [data-act="more"]');
  }, 90_000);
});

describe.each(ENGINES)("issue 302: the mock's look: %s", (engine) => {
  let p: Page;
  const state: { waiting: Waiting } = { waiting: null };
  const pane = () => `section[data-id="${sid}"]`;
  const status = () => p.locator(`${pane()} [data-ph-status]`);
  const style = (sel: string, keys: string[], pseudo?: string) =>
    p.locator(`${pane()} ${sel}`).evaluate(
      (e, [list, part]) => {
        const c = getComputedStyle(e, (part as string) || null);
        return (list as string[]).map((k) => c.getPropertyValue(k));
      },
      [keys, pseudo ?? ""],
    );
  beforeAll(async () => {
    if (!browsers.size) return;
    ({ p } = await open(engine, state));
  }, 90_000);
  afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

  it("says the status and project under the name, with one dot and bare buttons", async () => {
    if (!browsers.size) return;
    await status().waitFor();
    expect(await status().getAttribute("data-ws")).toBe("north");
    expect(["idle", "working", "done"]).toContain(
      await status().getAttribute("data-attn"),
    );
    expect(
      await p.locator(`${pane()} [data-pane-bar] [data-l]`).isVisible(),
    ).toBe(false);
    for (const sel of ['[data-act="more"]', '[data-read="terminal"]'])
      expect(await style(sel, ["border-top-width"])).toEqual(["0px"]);
    state.waiting = { why: "asked", what: "Ship it?" };
    await p
      .locator(`${pane()} [data-ph-status][data-attn="needs"]`)
      .waitFor({ timeout: 30_000 });
    state.waiting = null;
  }, 90_000);

  it("draws Send as tall as the box, with a readable placeholder", async () => {
    if (!browsers.size) return;
    const box = (await p.locator(`${pane()} form textarea`).boundingBox())!;
    const send = (await p
      .locator(`${pane()} form button[type="submit"]`)
      .boundingBox())!;
    expect(Math.abs(box.height - 44)).toBeLessThanOrEqual(1);
    expect(Math.abs(send.height - box.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(send.y - box.y)).toBeLessThanOrEqual(1);
    const [top, bottom] = await style("form textarea", [
      "padding-top",
      "padding-bottom",
    ]);
    expect(top).toBe(bottom);
    expect(await style("form textarea", ["opacity"], "::placeholder")).toEqual([
      "1",
    ]);
  }, 90_000);

  it("folds lines with a mark between rules, and counts what the steps did", async () => {
    if (!browsers.size) return;
    const tool = (id: string, name: string, text: string) => ({
      id,
      kind: "tool",
      tool: name,
      text,
    });
    await p.route(/\/agents\/scout\/conversation/, (r) =>
      r.fulfill({
        json: {
          ...CONVERSATION,
          items: [
            tool("0.0", "Read", "src/cart/total.ts"),
            tool("1.0", "Read", "src/cart/total.ts"),
            tool("2.0", "Read", "src/cart/discount.ts"),
            tool("3.0", "Bash", "npm test"),
            tool("4.0", "Bash", "npm test"),
            tool("5.0", "Edit", "src/cart/total.ts"),
            tool("6.0", "Edit", "src/cart/total.ts"),
          ],
        },
      }),
    );
    const steps = p.locator(`${pane()} details[data-agread="steps"]`);
    await p.locator(`${pane()} details[data-read="2"]`).waitFor({
      timeout: 30_000,
    });
    expect(await steps.getAttribute("data-ran")).toBe("2");
    expect(await steps.getAttribute("data-changed")).toBe("1");
    expect(
      await style('details[data-agread="steps"] summary', [
        "border-top-width",
        "border-bottom-width",
      ]),
    ).toEqual(["1px", "1px"]);
    expect(
      await style(
        'details[data-agread="steps"] summary',
        ["content"],
        "::before",
      ),
    ).toEqual(['"\u203a"']);
    const [back, paper] = await p.evaluate((sel) => {
      const el = document.querySelector(`${sel} [data-agread="box"]`)!;
      const probe = document.createElement("i");
      probe.style.background = "var(--bg)";
      el.append(probe);
      const want = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return [getComputedStyle(el).backgroundColor, want];
    }, pane());
    expect(back).toBe(paper);
  }, 90_000);

  it("says why there is no conversation in a strip above the box", async () => {
    if (!browsers.size) return;
    await p.route(/\/agents\/scout\/conversation/, (r) =>
      r.fulfill({ json: { supported: false, reason: "runtime" } }),
    );
    const why = p.locator(`${pane()} [data-agread="why"]:not(:empty)`);
    await why.waitFor({ timeout: 30_000 });
    expect(
      await why.evaluate((e) => ({
        inTerminal: !!e.closest("[data-term]"),
        aboveBox:
          e.getBoundingClientRect().bottom <=
          e
            .parentElement!.querySelector("form textarea")!
            .getBoundingClientRect().top,
        mono: getComputedStyle(e).fontFamily.includes("mono"),
      })),
    ).toEqual({ inTerminal: false, aboveBox: true, mono: false });
  }, 90_000);

  it("shows only its own line, not the general banner, when Den can't be reached", async () => {
    if (!browsers.size) return;
    await p.route(/\/api\//, (r) => r.abort());
    await p
      .locator(`${pane()} [data-agread="lost"]`)
      .waitFor({ timeout: 30_000 });
    await p.locator('[data-banner="net"]').waitFor({ state: "attached" });
    expect(await p.locator('[data-banner="net"]').isVisible()).toBe(false);
    expect(await status().getAttribute("data-attn")).not.toBeNull();
    expect(await p.locator(`${pane()} [data-ph-lost]`).isVisible()).toBe(true);
  }, 90_000);
});
