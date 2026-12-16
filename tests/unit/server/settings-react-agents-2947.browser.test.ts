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

const PANE = "[data-react-pane='agents']";
const SAVE = `${PANE} [data-act='save']`;
const BATCH =
  "[data-entry='agents.resume_batch'] [id='agents.resume_batch-in']";

async function open(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  const p = await ctx.newPage();
  const logs: string[] = [];
  p.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  p.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
  await p.goto(`${s!.base}/?settings=agents`);
  try {
    await p.waitForSelector(SAVE, { timeout: 15_000 });
  } catch (e) {
    const html = await p.evaluate(() =>
      JSON.stringify({
        hosts: document.querySelectorAll("[data-react-pane]").length,
        ids: [...document.querySelectorAll("[data-entry*=resume]")]
          .map(
            (e) =>
              `${e.getAttribute("data-entry")}:${e.className}:${e.children.length}`,
          )
          .slice(0, 8),
      }),
    );
    throw new Error(`${logs.join("\n")}\n---\n${html}`);
  }
  return p;
}

const reveal = async (p: Page) => {
  await p.click("[aria-controls='dn-more-agents']");
};

const stored = (p: Page) =>
  p.evaluate(async () => {
    const r = await fetch("/api/settings");
    return (await r.json()) as { agents_resume?: { batch?: number } };
  });

describe("2947: the agents settings pane is the React pane", () => {
  it("shows the pane's number rows and toggles as React, with one footer Save", async () => {
    if (!browser) return;
    const p = await open();
    await reveal(p);
    await p.waitForSelector(BATCH);
    expect(await p.inputValue(BATCH)).toBe("4");
    expect(await p.$$(SAVE)).toHaveLength(1);
    expect(await p.isDisabled(SAVE)).toBe(true);
    await p.context().close();
  });

  it("an edit wakes Save; Save stores it on the server and Save sleeps again", async () => {
    if (!browser) return;
    const p = await open();
    await reveal(p);
    await p.fill(BATCH, "7");
    await p.waitForTimeout(800);
    expect((await stored(p)).agents_resume?.batch).not.toBe(7);
    expect(await p.isDisabled(SAVE)).toBe(false);
    await p.click(SAVE);
    await p.waitForSelector(`${PANE} [data-state="saved"]`);
    expect(await p.isDisabled(SAVE)).toBe(true);
    expect((await stored(p)).agents_resume?.batch).toBe(7);
    expect(await p.inputValue(BATCH)).toBe("7");
    await p.context().close();
  });
});
