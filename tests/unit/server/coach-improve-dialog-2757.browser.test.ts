import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

const W = {
  from: "2026-12-15T12:00:00.000Z",
  to: "2026-12-22T12:00:00.000Z",
  days: 7,
};
const KINDS = [
  ["msg_repeat", "shop-builder", { sends_repeated: 6 }],
  ["ask_wait", "docs-writer", { asks: 7, ask_wait_min: 400 }],
  ["repeat_ask", "api-worker", { judged_yes: 4 }],
  ["trivial_ask", "web-worker", { judged_yes: 3 }],
  ["relay", "ops-helper", { judged_yes: 5 }],
  ["polling", "ci-watcher", { polls_per_day: 40 }],
] as const;
const FULL_SCREEN = ["polling"];

function seed(stateDir: string) {
  const dir = path.join(stateDir, "personas");
  fs.mkdirSync(dir, { recursive: true });
  for (const [, agent] of KINDS)
    fs.writeFileSync(
      path.join(dir, `${agent}.md`),
      [
        "---",
        `name: ${agent}`,
        "role: sde",
        "category: engineering",
        "description: Builds.",
        "runtime: den-claude",
        "model_version: latest",
        "permission_mode: ask",
        "---",
        "",
        "Build what the issue asks for.",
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
      findings: KINDS.map(([kind, agent, evidence]) => ({
        id: `${kind}:${agent}`,
        kind,
        agent,
        workspace: "local",
        title: "t",
        evidence,
        proposal: "p",
        window: W,
        persona: agent,
      })),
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

describe("2757: the Improve dialog for each finding", () => {
  it("has its row's title, and on a phone only the earlier kinds fill the screen", async () => {
    if (!browser) return;
    seed(s!.stateDir);
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    await signInPage(p, s!.stateDir, s!.base, "/server-agent?tab=coach");
    for (const [kind, agent] of KINDS) {
      const row = p.locator(`[data-finding="${kind}:${agent}"]`);
      const title = await row.locator("b").textContent();
      await row.locator('[data-act="improve"]').click();
      const dialog = p.locator("#co-improve");
      await dialog.locator("[data-will] li").waitFor();
      expect(await dialog.getByRole("heading").textContent()).toBe(title);
      const full = (await dialog.boundingBox())!.height === 844;
      expect(full).toBe(FULL_SCREEN.includes(kind));
      await p.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
    await ctx.close();
  }, 120_000);
});
