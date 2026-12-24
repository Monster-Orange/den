import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { pressFooterSave } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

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
  s = await startAgentsPageServer();
}, 90_000);
afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

describe("issue 3379: Settings › Project › What each agent may also read", () => {
  it("the dialog's link lands on the agent's list; add and remove reach the server", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    const sent: unknown[] = [];
    const reads = [
      {
        path: "/h/logs",
        shown: "~/logs",
        by: "coach",
        at: new Date().toISOString(),
      },
    ];
    await p.route("**/api/workspaces/*/agent-reads", (r) => {
      if (r.request().method() === "POST")
        sent.push(r.request().postDataJSON());
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          agents: [{ id: "ana", name: "Ana", reads }],
        }),
      });
    });
    await signInPage(
      p,
      s!.stateDir,
      s!.base,
      "/?settings=project-agents.reads.ana&project=north",
    );
    const row = p.locator(
      'dialog[open] [data-entry="workspace.agent_reads|ana"]',
    );
    await row.waitFor({ timeout: 20_000 });
    expect(
      await p.locator("dialog[open] [role=alert]:not([hidden])").count(),
    ).toBe(0);
    expect(
      await p
        .locator('dialog[open] [data-entry="workspace.agent_reads"] p')
        .count(),
    ).toBe(1);
    expect(await row.textContent()).toMatch(/Ana\D*1\b/);
    expect(await row.textContent()).toMatch(/\d{1,2}:\d{2}/);
    const field = p.locator('dialog[open] [data-entry$="|add|ana"] input');
    expect(await field.count()).toBe(0);
    await p.locator('dialog[open] [data-dn-action$="|open|ana"]').click();
    await field.fill("~/notes");
    expect(sent).toHaveLength(0);
    await pressFooterSave(p);
    await until("the add", async () => sent.length === 1, { timeout: 15_000 });
    await field.waitFor({ state: "detached", timeout: 15_000 });
    expect(
      await row.locator("button[data-dn-queue]").getAttribute("class"),
    ).not.toContain("danger");
    await row.locator("button[data-dn-queue]").click();
    expect(sent).toHaveLength(1);
    await pressFooterSave(p);
    await until("the remove", async () => sent.length === 2, {
      timeout: 15_000,
    });
    expect(sent).toEqual([
      { agent: "ana", path: "~/notes" },
      { agent: "ana", path: "/h/logs", remove: true },
    ]);
    await ctx.close();
  }, 90_000);
});
