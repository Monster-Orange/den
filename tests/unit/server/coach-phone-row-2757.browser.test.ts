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
] as const;

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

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
      agents: KINDS.map(([, agent]) => ({
        agent,
        workspace: "local",
        persona: agent,
        runtime: "den-claude",
        conversations: { inWindow: 1, total: 1, byWhy: {} },
        transcripts: 1,
      })),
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

describe("2757: a finding's buttons share one line on a phone", () => {
  it.each(["en", "es", "ja"])(
    "%s: every finding, Improve last, 44px, names kept for readers",
    async (language) => {
      if (!browser) return;
      seed(s!.stateDir);
      expect(await s!.settings({ language })).toBe(200);
      const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: "reduce",
      });
      const p = await ctx.newPage();
      await signInPage(p, s!.stateDir, s!.base, "/server-agent?tab=coach");
      await p
        .locator('[data-finding="relay:ops-helper"] [data-act="improve"]')
        .waitFor();
      const rows = await p.evaluate(() =>
        [...document.querySelectorAll("[data-finding]")].map((li) => {
          const buttons = [...li.querySelectorAll<HTMLElement>(".den-btn")];
          const boxes = buttons.map((b) => b.getBoundingClientRect());
          return {
            id: li.getAttribute("data-finding")!,
            acts: buttons.map((b) => b.dataset.act),
            tops: new Set(boxes.map((r) => Math.round(r.top))).size,
            low: boxes.filter((r) => r.height < 44).length,
            out: boxes.filter((r) => r.left < 0 || r.right > 390).length,
            startName:
              li
                .querySelector('[data-act="start"]')
                ?.getAttribute("aria-label") ?? "",
          };
        }),
      );
      expect(rows).toHaveLength(KINDS.length);
      for (const row of rows) {
        expect(row.acts).toEqual(["dismiss", "start", "tell", "improve"]);
        expect([row.id, row.tops, row.low, row.out]).toEqual([row.id, 1, 0, 0]);
        expect(row.startName).toContain(row.id.split(":").pop());
      }
      await ctx.close();
      await s!.settings({ language: null });
    },
    90_000,
  );
});
