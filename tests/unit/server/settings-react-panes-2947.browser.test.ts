import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { PANE_DRAWN, settledPane } from "./helpers/settings-popup.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: "agents:\n  max_concurrent: 8\n",
  });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

type Stored = {
  address_check?: { retries?: number };
  sessions?: { max_concurrent?: number };
  github?: { watches_max?: number };
  server_agent_self_update?: string;
  embed?: { url_max_chars?: number };
};

type Case = {
  pane: string;
  row: string;
  kind: "number" | "pick";
  to: string;
  stored: (d: Stored) => unknown;
  want: unknown;
};

const CASES: Case[] = [
  {
    pane: "general",
    row: "server.address_check_retries",
    kind: "number",
    to: "7",
    stored: (d) => d.address_check?.retries,
    want: 7,
  },
  {
    pane: "server",
    row: "server.sessions_max",
    kind: "number",
    to: "9",
    stored: (d) => d.sessions?.max_concurrent,
    want: 9,
  },
  {
    pane: "github",
    row: "server.github_watches_max",
    kind: "number",
    to: "60",
    stored: (d) => d.github?.watches_max,
    want: 60,
  },
  {
    pane: "updates",
    row: "server.self_update",
    kind: "pick",
    to: "auto",
    stored: (d) => d.server_agent_self_update,
    want: "auto",
  },
  {
    pane: "embed",
    row: "embed.url_max",
    kind: "number",
    to: "9000",
    stored: (d) => d.embed?.url_max_chars,
    want: 9000,
  },
];

async function open(pane: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  const p = await ctx.newPage();
  await p.goto(`${s!.base}/?settings=${pane}`);
  await p.waitForSelector(`[data-react-pane='${pane}']`, {
    state: "attached",
    timeout: 15_000,
  });
  return p;
}

const read = (p: Page) =>
  p.evaluate(async () => (await fetch("/api/settings")).json());

describe("2947: each plain-row settings pane is a React pane", () => {
  it.each(CASES)(
    "$pane: a plain row is a React row, saved through the footer Save",
    async (c) => {
      if (!browser) return;
      const p = await open(c.pane);
      const host = `[data-react-row='${c.row}']`;
      await p.waitForSelector(host, { state: "attached" });
      if (!(await p.isVisible(host))) {
        await p.click(`[data-pane='${c.pane}'] [aria-controls^='dn-more-']`);
      }
      await p.waitForSelector(host);
      const row = `[data-entry='${c.row}']`;
      if (c.kind === "number") await p.fill(`${row} input`, c.to);
      else await p.check(`${row} input[value='${c.to}']`, { force: true });
      await p.waitForSelector(`${row}[data-dn-changed]`);
      expect(c.stored(await read(p))).not.toBe(c.want);
      await p.click("[data-dn-foot='save']");
      await p.waitForFunction(
        async ([get, want]) => {
          const d = await (await fetch("/api/settings")).json();
          return new Function("d", `return (${get})(d)`)(d) === want;
        },
        [c.stored.toString(), c.want] as [string, unknown],
        { timeout: 15_000 },
      );
      await p.context().close();
    },
  );
});

describe("2947: moving between React panes in one Settings dialog", () => {
  it("every React pane keeps its own React rows, forward and back, and its field still takes an edit", async () => {
    if (!browser) return;
    const stops = [
      ...CASES.map((c) => ({ pane: c.pane, row: c.row })),
      { pane: "agents", row: "agents.max_concurrent" },
      { pane: "tests", row: "server.gate_cpu" },
    ];
    const p = await open(stops[0]!.pane);
    const counts = new Map<string, number>();
    const visit = async (pane: string, row: string) => {
      await p.locator(`dialog[open] a[data-pane="${pane}"]`).click();
      await p.waitForSelector(
        `dialog[open] section[data-pane="${pane}"]:not([hidden])`,
      );
      await p.waitForSelector(`[data-react-row='${row}']`, {
        state: "attached",
      });
      return p
        .locator(`dialog[open] section[data-pane="${pane}"] [data-react-row]`)
        .count();
    };
    for (const { pane, row } of stops) counts.set(pane, await visit(pane, row));
    for (const { pane, row } of [...stops].reverse())
      expect({ pane, rows: await visit(pane, row) }).toEqual({
        pane,
        rows: counts.get(pane),
      });
    const last = stops[0]!;
    expect(await visit(last.pane, last.row)).toBe(counts.get(last.pane));
    if (!(await p.isVisible(`[data-react-row='${last.row}']`)))
      await p.click(`[data-pane='${last.pane}'] [aria-controls^='dn-more-']`);
    const field = `[data-entry='${last.row}'] input`;
    const edited = String(Number(await p.inputValue(field)) + 1);
    await p.fill(field, edited);
    await p.waitForSelector(`[data-entry='${last.row}'][data-dn-changed]`);
    await p.context().close();
  });
});

describe("3081: a drawn Settings pane has already swapped in its React rows", () => {
  it.each(["server", "general", "agents"])(
    "%s: when the pane counts as drawn, its rows are already the React rows, even when the island is slow",
    async (pane) => {
      if (!browser) return;
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        reducedMotion: "reduce",
      });
      await signIn(ctx, s!.stateDir, s!.base);
      const p = await ctx.newPage();
      let release = () => {};
      const held = new Promise<void>((done) => (release = done));
      await p.route(
        (u) => u.pathname === "/islands/settings.js",
        async (r) => {
          await held;
          await r.fallback();
        },
      );
      await p.goto(`${s!.base}/?settings=${pane}`);
      await p.waitForSelector(
        `dialog[open] section[data-pane="${pane}"] [data-dn-row]`,
      );
      expect(await p.evaluate(PANE_DRAWN)).toBe(false);
      release();
      await settledPane(p);
      const now = await p.evaluate((name) => {
        const sec = `dialog[open] section[data-pane="${name}"]`;
        return {
          react: document.querySelectorAll(`${sec} [data-react-row]`).length,
          pending: document.querySelectorAll("[data-react-pending]").length,
        };
      }, pane);
      expect(now.pending).toBe(0);
      expect(now.react).toBeGreaterThan(0);
      await p.unrouteAll({ behavior: "wait" });
      await ctx.close();
    },
  );
});
