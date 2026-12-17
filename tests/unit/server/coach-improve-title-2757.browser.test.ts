import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const errors: string[] = [];

const W = {
  from: "2026-11-15T12:00:00.000Z",
  to: "2026-11-22T12:00:00.000Z",
  days: 7,
};
const AGENT = "den-worker-52";
const PERSONA = "p-relay-title-2757";

function seed(stateDir: string) {
  const dir = path.join(stateDir, "personas");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${PERSONA}.md`),
    [
      "---",
      `name: ${PERSONA}`,
      "role: sde",
      "category: engineering",
      "description: Builds.",
      "runtime: den-claude",
      "model_version: latest",
      "permission_mode: ask",
      "---",
      "",
      "Build it.",
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  const latest = path.join(stateDir, "coach", "latest.json");
  fs.mkdirSync(path.dirname(latest), { recursive: true });
  fs.writeFileSync(
    latest,
    JSON.stringify({
      version: 1,
      ranAt: W.to,
      window: W,
      agents: [],
      totals: { calls: 0, output_M: 0, compactions: 0 },
      totalsPerDay: {},
      cost: { model: null, tokens: 0 },
      findings: [
        {
          id: `relay:${AGENT}`,
          kind: "relay",
          agent: AGENT,
          workspace: "local",
          title: "t",
          evidence: { judged_yes: 5 },
          proposal: "p",
          window: W,
          persona: PERSONA,
        },
      ],
    }),
    { mode: 0o600 },
  );
  fs.rmSync(path.join(stateDir, "coach", "applies.json"), { force: true });
}

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    fresh: true,
    distYml: "agents:\n  coach:\n    enabled: true",
  });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

describe("2757: the Improve dialog's Japanese title wraps naturally", () => {
  it("the first line holds more than the agent's name", async () => {
    if (!browser) return;
    seed(s!.stateDir);
    expect(await s!.settings({ language: "ja" })).toBe(200);
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    await signInPage(p, s!.stateDir, s!.base, "/server-agent?tab=coach");
    await p
      .locator('[data-note="coach-findings-table"] [data-act="coach-improve"]')
      .click();
    await p.locator("#co-improve h2").waitFor({ timeout: 10_000 });
    const firstLine = await p.evaluate(() => {
      const h = document.querySelector("#co-improve h2")!;
      const node = h.firstChild as Text;
      const r = document.createRange();
      const tops: number[] = [];
      for (let i = 0; i < node.length; i++) {
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        const b = r.getBoundingClientRect();
        if (b.width) tops.push(Math.round(b.top));
      }
      const n = tops.findIndex((t) => t > tops[0] + 4);
      return { n: n < 0 ? node.length : n, total: node.length };
    });
    expect(firstLine.total).toBeGreaterThan(AGENT.length + 2);
    expect(firstLine.n).toBeGreaterThan(AGENT.length + 2);
    await ctx.close();
    await s!.settings({ language: null });
  }, 90_000);
});
