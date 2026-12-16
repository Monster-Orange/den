import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser, type BrowserEngine } from "../helpers/browser.js";

const ENGINES: BrowserEngine[] = ["chromium", "webkit"];
const browsers: Partial<Record<BrowserEngine, Browser>> = {};
let s: AgentsPageServer | null = null;

beforeAll(async () => {
  for (const engine of ENGINES) {
    try {
      browsers[engine] = await launchBrowser(engine);
    } catch (err) {
      if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
      throw err;
    }
  }
  s = await startAgentsPageServer({});
  s.seed({
    id: "north-agent",
    persona: "planner",
    workspace: "north",
    startedAt: "2026-11-13T09:00:00.000Z",
    stoppedAt: "2026-11-13T09:00:30.000Z",
  });
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: ENGINES.map((e) => browsers[e] ?? null),
    servers: [s],
  });
});

async function open(
  engine: BrowserEngine,
  width: number,
  theme: string,
  count: number,
): Promise<Page> {
  const ctx = await browsers[engine]!.newContext({
    viewport: { width, height: 800 },
    colorScheme: theme === "dark" ? "dark" : "light",
  });
  const p = await ctx.newPage();
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.route("**/api/sessions*", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    const rows: Record<string, unknown>[] = body.sessions ?? [];
    const one = rows.find((row) => row.agent === "north-agent");
    if (one) {
      Object.assign(one, {
        state: "running",
        stoppedAt: null,
        attn: "done",
        attnSince: "2026-11-13T09:05:00.000Z",
      });
      for (let i = 1; i < count; i++)
        rows.push({
          ...one,
          id: `${one.id}-${i}`,
          agent: `north-agent-${i}`,
          displayName: `north-agent-${i}`,
        });
    }
    await r.fulfill({ response: res, json: body });
  });
  await p.addInitScript(() => {
    localStorage.setItem("den-agents-by", "mine");
  });
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForSelector("[data-act='mark-seen']");
  return p;
}

const skip = () =>
  !browsers.chromium && process.env.DEN_SKIP_BROWSER_TESTS === "1";

const gap = (p: Page) =>
  p.$eval("[data-band='mine']", (band) => {
    const n = band.querySelector("[data-count]")!.getBoundingClientRect();
    const b = band
      .querySelector("[data-act='mark-seen']")!
      .getBoundingClientRect();
    return Math.round((b.left - n.right) * 10) / 10;
  });

describe("issue 2905: My order keeps a gap between the count and Mark all seen", () => {
  for (const engine of ENGINES)
    for (const [width, theme, count] of [
      [390, "light", 12],
      [390, "light", 120],
      [390, "dark", 120],
      [320, "light", 1],
      [320, "dark", 1],
      [1280, "light", 1],
    ] as const)
      it(`${engine} at ${width} px, ${theme}, ${count} done`, async () => {
        if (skip()) return;
        const p = await open(engine, width, theme, count);
        try {
          expect(await gap(p)).toBeGreaterThanOrEqual(8);
          if (process.env.DEN_SHOTS_DIR)
            await p.screenshot({
              path: `${process.env.DEN_SHOTS_DIR}/mark-seen-gap-${engine}-${width}-${theme}-${count}.png`,
            });
        } finally {
          await p.context().close();
        }
      }, 60_000);
});
