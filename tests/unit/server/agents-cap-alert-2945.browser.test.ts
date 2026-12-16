import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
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
  s = await startAgentsPageServer({
    userYml: "agents:\n  max_concurrent: 1\n",
  });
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
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p = await ctx.newPage();
  await p.goto(`${s.base}/agents?ws=north`);
  await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
    timeout: 20_000,
  });
  await p.click("#ag-start");
  await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
  await p.click('#ag-persona [data-pid="planner"]');
  await p.click("#ag-go");
  await p.waitForFunction(
    () => document.querySelectorAll("#agl button[data-id]").length >= 2,
    undefined,
    { timeout: 30_000 },
  );
  await ctx.close();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: s ? [s] : [] });
});

async function atCap(): Promise<{ p: Page; close: () => Promise<void> }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  await seeWhatsNew(ctx, s!.base);
  const p = await ctx.newPage();
  await p.goto(`${s!.base}/agents?ws=north`);
  await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
    timeout: 20_000,
  });
  await p.click("#ag-start");
  await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
  await p.click('#ag-persona [data-pid="planner"]');
  await p.click("#ag-go");
  return { p, close: () => ctx.close() };
}

describe("issue 2945: starting an agent at the cap shows the limit alert with its two fixes", () => {
  it("the alert names the count and the action; no status, no request id, no Report", async () => {
    if (!browser || !s) return;
    const { p, close } = await atCap();
    const card = p.locator('den-busy > [data-bz-card][data-state="known"]');
    await card.waitFor({ timeout: 30_000 });
    expect(await card.getAttribute("data-kind")).toBe("limit");
    expect(await card.locator("h2").textContent()).toContain("1");
    expect(await card.locator("[data-bz-line]").textContent()).toMatch(
      /^Planner /,
    );
    expect(await card.locator('[data-bz="report"], pre').count()).toBe(0);
    expect(await card.textContent()).not.toMatch(/429|request [0-9a-f]{6}/);
    const hrefs = await card
      .locator("[data-bz-ft] a")
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(hrefs).toEqual([
      "/agents?state=running",
      "/settings?q=agents.max_concurrent",
    ]);
    await close();
  });

  it("See running agents lands on the running list; Change the agent limit lands on the focused row", async () => {
    if (!browser || !s) return;
    const a = await atCap();
    const card = a.p.locator('den-busy > [data-bz-card][data-state="known"]');
    await card.waitFor({ timeout: 30_000 });
    await card.locator('a[href="/agents?state=running"]').click();
    await a.p.waitForURL(/state=running/);
    await a.p.waitForSelector('#agl [data-note="running-only"]');
    expect(
      await a.p
        .locator("#agl button[data-id]")
        .evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.id)),
    ).toContain(runningId);
    await a.close();

    const b = await atCap();
    const card2 = b.p.locator('den-busy > [data-bz-card][data-state="known"]');
    await card2.waitFor({ timeout: 30_000 });
    await card2.locator('a[href="/settings?q=agents.max_concurrent"]').click();
    await b.p.waitForFunction(
      () =>
        !!document.activeElement?.closest(
          '[data-setting="agents.max_concurrent"], [data-entry="agents.max_concurrent"]',
        ),
      undefined,
      { timeout: 20_000 },
    );
    await b.close();
  });

  it("an error that is not a known refusal keeps today's box with Report", async () => {
    if (!browser || !s) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    await signIn(ctx, s.stateDir, s.base);
    await seeWhatsNew(ctx, s.base);
    const p = await ctx.newPage();
    await p.route("**/api/workspaces/*/agents", (r) =>
      r.request().method() !== "POST"
        ? r.fallback()
        : r.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ ok: false, error: "boom", code: "boom" }),
          }),
    );
    await p.goto(`${s.base}/agents?ws=north`);
    await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
      timeout: 20_000,
    });
    await p.click("#ag-start");
    await p.waitForSelector("#ag-dlg[open]", { timeout: 20_000 });
    await p.click('#ag-persona [data-pid="planner"]');
    await p.click("#ag-go");
    const card = p.locator(
      "den-busy > [data-bz-card]:not([data-state=working])",
    );
    await card.waitFor({ timeout: 30_000 });
    expect(await card.getAttribute("data-state")).not.toBe("known");
    await card.locator('[data-bz="details"]').click();
    expect(await card.locator('[data-bz="report"]').count()).toBe(1);
    await ctx.close();
  });
});
