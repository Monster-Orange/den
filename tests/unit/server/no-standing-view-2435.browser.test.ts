import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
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

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  for (const [i, id] of ["lead-agent", "worker-agent"].entries())
    s.seed({
      id,
      persona: "planner",
      workspace: "north",
      startedAt: `2026-11-13T09:0${i}:00.000Z`,
      stoppedAt: `2026-11-13T09:0${i}:30.000Z`,
    });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(width: number, saved: string) {
  const ctx = await browser!.newContext({ viewport: { width, height: 800 } });
  const p = await ctx.newPage();
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.route("**/api/sessions*", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    for (const row of body.sessions ?? [])
      Object.assign(row, {
        standing: true,
        sessionNo: 3,
        poc: row.agent === "lead-agent",
      });
    await r.fulfill({ response: res, json: body });
  });
  await p.addInitScript((by) => {
    try {
      localStorage.setItem("den-agents-by", by);
    } catch {
      /* empty */
    }
  }, saved);
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForSelector("[data-by-switch]");
  await p.waitForFunction(() =>
    document.body.textContent!.includes("worker-agent"),
  );
  return p;
}

const skip = () => !browser && process.env.DEN_SKIP_BROWSER_TESTS === "1";

describe("issue 2435: the Agents list has no Standing view", () => {
  for (const width of [1280, 390])
    it(`at ${width}px the switch offers need, project and mine, though agents are standing`, async () => {
      if (skip()) return;
      const p = await open(width, "need");
      try {
        const keys = await p.$$eval("[data-by-switch] button[data-by]", (bs) =>
          bs.map((b) => (b as HTMLElement).dataset.by),
        );
        expect(keys).toEqual(["need", "project", "mine"]);
        expect(await p.locator("[data-standing-section]").count()).toBe(0);
      } finally {
        await p.context().close();
      }
    });

  it("a saved Standing view opens the default view with the list shown", async () => {
    if (skip()) return;
    const p = await open(1280, "standing");
    try {
      const pressed = await p.$$eval(
        "[data-by-switch] button[aria-pressed='true']",
        (bs) => bs.map((b) => (b as HTMLElement).dataset.by),
      );
      expect(pressed).toEqual(["need"]);
      expect(await p.locator("[data-agent]").count()).toBeGreaterThan(0);
      expect(await p.locator("[data-standing-section]").count()).toBe(0);
    } finally {
      await p.context().close();
    }
  });
});
