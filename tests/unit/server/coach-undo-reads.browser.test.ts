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
const ID = "subagent_opus:opus-agent";

function seed(stateDir: string, persona: string) {
  const dir = path.join(stateDir, "personas");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${persona}.md`),
    [
      "---",
      `name: ${persona}`,
      "display_name: Builder",
      "role: sde",
      "category: engineering",
      "description: Builds.",
      "runtime: den-claude",
      "model_version: latest",
      "permission_mode: ask",
      "---",
      "",
      "x-build",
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

const NOTE = (kind: string) => `[data-note="coach-reads-${kind}"]`;
const UNDO = '[data-finding] [data-act="coach-unapply"]';
const applied = (state: string) => ({
  state,
  undo: true,
  approval: "a1",
  at: W.to,
  ...(state === "waiting"
    ? { reads: [{ path: "~/asked-folder", state: "waiting" }], lines: false }
    : {}),
});

async function open(width: number) {
  seed(s!.stateDir, `reads-${width}`);
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    ...(width < 600 ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  let extra: Record<string, unknown> = { applied: applied("waiting") };
  let answer: Record<string, unknown> = {};
  let after = extra;
  await p.route(/\/api\/coach(\?.*)?$/, async (r: Route) => {
    const res = await r.fetch();
    const body = (await res.json()) as { findings: object[] };
    body.findings = body.findings.map((f) => ({ ...f, ...extra }));
    await r.fulfill({ response: res, json: body });
  });
  await p.route("**/api/coach/unapply", (r: Route) => {
    extra = after;
    return r.fulfill({ json: { ok: true, reads: answer } });
  });
  await signInPage(p, s!.stateDir, s!.base, "/server-agent?tab=coach");
  await p.waitForSelector("[data-finding]", { timeout: 20_000 });
  const next = (
    nextExtra: Record<string, unknown>,
    nextAnswer: Record<string, unknown>,
  ) => {
    after = nextExtra;
    answer = nextAnswer;
  };
  return { p, next };
}

describe("Coach Undo and folder access", () => {
  for (const width of [1440, 390])
    it(`at ${width}: Undo shows while a request waits, then says what happened to the folder`, async () => {
      if (!browser) return;
      const { p, next } = await open(width);
      await p.locator(UNDO).waitFor({ timeout: 15_000 });
      if (width < 600) expect(await under44(p, "[data-finding]")).toEqual([]);
      next({}, { cut: [], back: ["~/taken-back"], still: [] });
      await p.waitForResponse(/\/api\/coach$/);
      await p.locator(UNDO).click();
      await p.getByText("~/taken-back").waitFor({ timeout: 15_000 });
      expect(await p.locator(NOTE("cut")).count()).toBe(0);
      await p.unrouteAll({ behavior: "ignoreErrors" });
      await p.context().close();

      const two = await open(width);
      two.next(
        { readsLeft: ["~/kept-folder"] },
        { cut: ["~/cut-folder"], back: [], still: ["~/kept-folder"] },
      );
      await two.p.waitForResponse(/\/api\/coach$/);
      await two.p.locator(UNDO).click();
      await two.p.locator(NOTE("cut")).waitFor({ timeout: 15_000 });
      expect(await two.p.locator(`${NOTE("cut")} code`).textContent()).toBe(
        "~/cut-folder",
      );
      const link = two.p.locator(`${NOTE("still")} a`);
      expect(await link.getAttribute("href")).toBe(
        "/?settings=project-agents.reads.opus-agent&project=local",
      );
      if (width < 600)
        expect(await under44(two.p, "[data-finding]")).toEqual([]);
      const doc = await two.p.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
      }));
      expect(doc.sw).toBeLessThanOrEqual(doc.cw);
      expect(errors).toEqual([]);
      await two.p.unrouteAll({ behavior: "ignoreErrors" });
      await two.p.context().close();
    }, 90_000);
});
