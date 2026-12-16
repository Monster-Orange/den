import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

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
