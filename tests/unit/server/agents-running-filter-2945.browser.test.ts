import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let runningId = "";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:scout",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  runningId = info.ref.id;
  s.seed({
    id: "scout",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: runningId },
    sessionName: "acme-north:scout",
  });
  s.seed({
    id: "napper",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    sessionName: "acme-north:napper",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: s ? [s] : [] });
});

async function land(query: string) {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  await seeWhatsNew(ctx, s!.base);
  const p = await ctx.newPage();
  await p.goto(`${s!.base}/agents${query}`);
  await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
    timeout: 20_000,
  });
  return { p, ctx };
}

const ids = (p: import("playwright").Page) =>
  p
    .locator("#agl button[data-id]")
    .evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.id));

describe("issue 2945: /agents?state=running lists the running agents only", () => {
  it("without the filter the list has both agents", async () => {
    if (!browser || !s) return;
    const { p, ctx } = await land("");
    const all = await ids(p);
    expect(all.length).toBeGreaterThanOrEqual(2);
    await ctx.close();
  });

  it("with it the stopped agent is gone, a note says so, and Show all brings it back", async () => {
    if (!browser || !s) return;
    const { p, ctx } = await land("?state=running");
    const shown = await ids(p);
    expect(shown).toContain(runningId);
    expect(shown).toEqual([runningId]);
    const note = p.locator('#agl [data-note="running-only"]');
    expect(await note.count()).toBe(1);
    await note.locator("button").click();
    await p.waitForFunction(
      () => document.querySelectorAll("#agl button[data-id]").length >= 2,
    );
    expect(await p.locator('#agl [data-note="running-only"]').count()).toBe(0);
    await ctx.close();
  });
});
