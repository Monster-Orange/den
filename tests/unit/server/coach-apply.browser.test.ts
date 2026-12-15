import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Request, Route } from "playwright";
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
const ID = "subagent_opus:opus-agent";

function seed(stateDir: string, persona: string) {
  const dir = path.join(stateDir, "personas");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${persona}.md`),
    [
      "---",
      `name: ${persona}`,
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
          id: ID,
          kind: "subagent_opus",
          agent: "opus-agent",
          workspace: "local",
          title: "t",
          evidence: { subagent_opus_pct: 87, subagent_calls: 140 },
          proposal: "p",
          window: W,
          persona,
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

const AGAIN = /"co\.ap\.again":\s*"([^"]+)"/.exec(
  fs.readFileSync(
    path.join(__dirname, "../../../src/page-frame/ui/shell.js"),
    "utf-8",
  ),
)![1];

const SLOW_RUNNER_MS = 12_000;

function coachChecks(p: Page) {
  const c = { inFlight: 0, ended: 0, slowRunner: false };
  const isCheck = (r: Request) =>
    r.method() === "GET" && new URL(r.url()).pathname === "/api/coach";
  const end = (r: Request) => {
    if (isCheck(r)) (c.inFlight--, c.ended++);
  };
  p.on("request", (r) => void (isCheck(r) && c.inFlight++));
  p.on("requestfinished", end);
  p.on("requestfailed", end);
  return c;
}

async function until(ok: () => boolean, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`not settled in ${ms} ms`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function open(width: number, persona: string) {
  seed(s!.stateDir, persona);
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    ...(width < 600 ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  let release!: () => void;
  const gate = new Promise<void>((ok) => (release = ok));
  await p.route("**/api/coach/apply", async (r: Route) => {
    await gate;
    await r.continue();
  });
  const checks = coachChecks(p);
  await p.route("**/api/coach", async (r: Route) => {
    if (checks.slowRunner)
      await new Promise((ok) => setTimeout(ok, SLOW_RUNNER_MS));
    await r.continue();
  });
  await signInPage(p, s!.stateDir, s!.base, "/server-agent?tab=coach");
  await p
    .locator('[data-note="coach-findings-table"]')
    .waitFor({ state: "attached", timeout: 20_000 });
  return { p, release, checks };
}

async function later(p: Page) {
  const btn = p.locator("#den-ap-later");
  try {
    await btn.waitFor({ state: "visible", timeout: 5_000 });
    await btn.click();
  } catch {
    /* empty */
  }
}

async function under44(p: Page, sel: string) {
  return p.evaluate((q) => {
    const out: string[] = [];
    for (const root of document.querySelectorAll(q))
      for (const el of root.querySelectorAll("button, a, [role=button]")) {
        const b = el.getBoundingClientRect();
        if (b.width && b.height && b.height < 44)
          out.push(`${el.textContent?.trim()} ${b.height}`);
      }
    return out;
  }, sel);
}

describe("Coach Apply", () => {
  for (const width of [1440, 390])
    it(`at ${width}: dots in Apply, Waiting for Allow, the bell's card, Allow, then Applied`, async () => {
      if (!browser) return;
      const persona = `opus-user-${width}`;
      const { p, release } = await open(width, persona);
      const scope =
        width < 600
          ? '[data-note="coach-finding-cards"]'
          : '[data-note="coach-findings-table"]';
      const apply = p.locator(`${scope} [data-act="coach-improve"]`);
      await expect(apply.textContent()).resolves.toBe("Improve");
      expect(
        await p.locator(`${scope} [data-note="coach-change"]`).textContent(),
      ).toContain(
        `Proposed change: Set ${persona}’s subagent model to Sonnet.`,
      );
      if (width < 600) expect(await under44(p, scope)).toEqual([]);
      await apply.click();
      await p.locator('#co-improve [value="ok"]').click();
      await expect(apply.getAttribute("aria-busy")).resolves.toBe("true");
      expect(await apply.isDisabled()).toBe(true);
      release();
      await p
        .locator(`${scope} [data-apply-state="waiting"]`)
        .waitFor({ timeout: 15_000 });
      expect(await p.locator(`${scope} [data-act="coach-improve"]`).count()).toBe(
        0,
      );
      expect(
        await p.locator(`${scope} [data-act="coach-dismiss"]`).count(),
      ).toBe(0);
      const file = path.join(s!.stateDir, "personas", `${persona}.md`);
      expect(fs.readFileSync(file, "utf-8")).not.toMatch(/subagent_model/);
      await later(p);
      await p.locator(`${scope} [data-act="coach-bell"]`).click();
      const card = p.locator("[data-bell-coach]");
      await card.waitFor({ timeout: 15_000 });
      const text = (await card.textContent()) ?? "";
      for (const words of [
        `asks to change ${persona}`,
        "From the Coach finding “opus-agent runs its subagents on Opus”.",
        `Set ${persona}’s subagent model to Sonnet.`,
        "87% of 140 subagent calls ran on Opus",
        `Yes: set it back in ${persona}’s persona.`,
      ])
        expect(text).toContain(words);
      if (width < 600) {
        expect(await under44(p, "[data-bell-coach]")).toEqual([]);
        const [a, d] = await Promise.all(
          ["allow", "deny"].map((b) =>
            card.locator(`[data-bell="${b}"]`).boundingBox(),
          ),
        );
        expect(d!.y).toBeGreaterThan(a!.y);
        expect(d!.y + d!.height).toBeLessThanOrEqual(844);
      }
      await card.locator('[data-bell="allow"]').click();
      await p.keyboard.press("Escape");
      await p
        .locator(`${scope} [data-apply-state="applied"]`)
        .waitFor({ timeout: 15_000 });
      expect(fs.readFileSync(file, "utf-8")).toMatch(
        /^subagent_model: sonnet$/m,
      );
      const doc = await p.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
      }));
      expect(doc.sw).toBeLessThanOrEqual(doc.cw);
      expect(errors).toEqual([]);
      await p.context().close();
    }, 90_000);

  it("Deny in the bell: the row says Denied, with Apply again and Dismiss, without a reload", async () => {
    if (!browser) return;
    const persona = "opus-user-deny";
    const { p, release } = await open(1440, persona);
    const scope = '[data-note="coach-findings-table"]';
    await p.locator(`${scope} [data-act="coach-improve"]`).click();
    await p.locator('#co-improve [value="ok"]').click();
    release();
    await p
      .locator(`${scope} [data-apply-state="waiting"]`)
      .waitFor({ timeout: 15_000 });
    await later(p);
    await p.locator("#den-bell").click();
    const card = p.locator("[data-bell-coach]");
    await card.waitFor({ timeout: 15_000 });
    await card.locator('[data-bell="deny"]').click();
    await p.keyboard.press("Escape");
    await p
      .locator(`${scope} [data-apply-state="denied"]`)
      .waitFor({ timeout: 15_000 });
    await expect(
      p.locator(`${scope} [data-act="coach-improve"]`).textContent(),
    ).resolves.toBe(AGAIN);
    expect(await p.locator(`${scope} [data-act="coach-dismiss"]`).count()).toBe(
      1,
    );
    const file = path.join(s!.stateDir, "personas", `${persona}.md`);
    expect(fs.readFileSync(file, "utf-8")).not.toMatch(/subagent_model/);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("Deny in another tab while this one is hidden: shown again, the row says Denied", async () => {
    if (!browser) return;
    const persona = "opus-user-other-tab";
    const { p, release, checks } = await open(1440, persona);
    const scope = '[data-note="coach-findings-table"]';
    await p.locator(`${scope} [data-act="coach-improve"]`).click();
    await p.locator('#co-improve [value="ok"]').click();
    release();
    await p
      .locator(`${scope} [data-apply-state="waiting"]`)
      .waitFor({ timeout: 15_000 });
    await later(p);
    checks.slowRunner = true;
    const shown = (hidden: boolean) =>
      p.evaluate((h) => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          get: () => h,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, hidden);
    const ended = checks.ended;
    await shown(true);
    await until(() => checks.ended > ended && checks.inFlight === 0, 45_000);
    checks.slowRunner = false;
    const other = await p.context().newPage();
    await other.goto(`${s!.base}/server-agent?tab=coach`);
    await later(other);
    await other.locator("#den-bell").click();
    const card = other.locator("[data-bell-coach]");
    await card.waitFor({ timeout: 15_000 });
    await card.locator('[data-bell="deny"]').click();
    await other
      .locator(`${scope} [data-apply-state="denied"]`)
      .waitFor({ timeout: 15_000 });
    await other.close();
    await shown(false);
    await p
      .locator(`${scope} [data-apply-state="denied"]`)
      .waitFor({ timeout: 2_500 });
    await expect(
      p.locator(`${scope} [data-act="coach-improve"]`).textContent(),
    ).resolves.toBe(AGAIN);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);
});
