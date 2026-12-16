import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const IDS = ["north-a", "north-b", "north-c"];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  for (const id of IDS)
    s.seed({
      id,
      persona: "planner",
      workspace: "north",
      startedAt: "2026-11-13T09:00:00.000Z",
      stoppedAt: "2026-11-13T09:00:30.000Z",
    });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(opts: { keep: string[]; pinned?: string }): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const p = await ctx.newPage();
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.route("**/api/sessions*", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    body.sessions = (body.sessions ?? [])
      .filter((row: { agent?: string }) =>
        opts.keep.includes(String(row.agent)),
      )
      .map((row: { agent?: string }) =>
        row.agent === opts.pinned ? { ...row, pinned: true, pin: 1 } : row,
      );
    await r.fulfill({ response: res, json: body });
  });
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForSelector("#ag-count");
  await p.waitForFunction(
    () => (document.querySelector("#ag-count")?.textContent ?? "").length > 0,
  );
  return p;
}

const skip = () => !browser && process.env.DEN_SKIP_BROWSER_TESTS === "1";

const line = (p: Page) => p.textContent("#ag-count").then((t) => t ?? "");
const band = (p: Page) =>
  p
    .locator("#agl [data-stopped] summary")
    .textContent()
    .then((t) => (t ?? "").trim());
const bandRows = (p: Page) =>
  p.$$eval("#agl [data-stopped] [data-agent]", (rows) => rows.length);

describe("issue 2847: the line under the title agrees with the list's Stopped band", () => {
  it("0 running and 3 stopped: the line carries the band's own words", async () => {
    if (skip()) return;
    const p = await open({ keep: IDS });
    try {
      expect(await bandRows(p)).toBe(3);
      expect(await line(p)).toContain(await band(p));
    } finally {
      await p.context().close();
    }
  });

  it("a pinned stopped agent is not in the Stopped band, so not in the line's count", async () => {
    if (skip()) return;
    const p = await open({ keep: IDS, pinned: "north-a" });
    try {
      expect(await bandRows(p)).toBe(2);
      expect(await line(p)).toContain(await band(p));
    } finally {
      await p.context().close();
    }
  });

  it("no stopped agents: the line has no stopped part", async () => {
    if (skip()) return;
    const p = await open({ keep: [] });
    try {
      expect(await p.locator("#agl [data-stopped]").count()).toBe(0);
      expect(await line(p)).not.toContain("(");
    } finally {
      await p.context().close();
    }
  });
});
