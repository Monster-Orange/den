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
    for (const row of body.sessions ?? [])
      if (row.agent === "north-agent")
        Object.assign(row, {
          state: "running",
          stoppedAt: null,
          attn: "done",
          attnSince: "2026-11-13T09:05:00.000Z",
        });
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
    for (const [width, theme] of [
      [390, "light"],
      [390, "dark"],
      [320, "light"],
      [320, "dark"],
      [1280, "light"],
    ] as const)
      it(`${engine} at ${width} px, ${theme}`, async () => {
        if (skip()) return;
        const p = await open(engine, width, theme);
        try {
          expect(await gap(p)).toBeGreaterThanOrEqual(8);
          if (process.env.DEN_SHOTS_DIR)
            await p.screenshot({
              path: `${process.env.DEN_SHOTS_DIR}/mark-seen-gap-${engine}-${width}-${theme}.png`,
            });
        } finally {
          await p.context().close();
        }
      }, 60_000);
});
