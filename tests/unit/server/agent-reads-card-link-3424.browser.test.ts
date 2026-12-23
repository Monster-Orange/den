import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { denAuth } from "./helpers/den-auth.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let held = "";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  s.seed({ id: "ana", workspace: "north" });
  const r = await fetch(`${s.base}/api/approvals`, {
    method: "POST",
    headers: { "content-type": "application/json", ...denAuth(s.stateDir) },
    body: JSON.stringify({
      action: "agent_read_allow",
      args: { agent: "ana", project: "north", path: "/var/log" },
    }),
  });
  expect(r.status).toBe(202);
  held = ((await r.json()) as { id: string }).id;
}, 90_000);
afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const CARD = "/?settings=project-agents.reads.ana&project=north";

async function page(width: number) {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await seeWhatsNew(ctx, s!.base);
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, "/");
  return p;
}
const landed = (p: Awaited<ReturnType<typeof page>>) =>
  p
    .locator('dialog[open] [data-entry="workspace.agent_reads|ana"]')
    .waitFor({ timeout: 20_000 });

describe("issue 3424: Settings on the Allow card is a link", () => {
  it("in the Allow dialog it opens that agent's card", async () => {
    if (!browser) return;
    const p = await page(390);
    await p.locator("#den-ap-review").click({ timeout: 20_000 });
    const link = p.locator("#den-ap-det a");
    await link.waitFor({ timeout: 20_000 });
    expect(await link.getAttribute("href")).toBe(CARD);
    expect(await p.locator("#den-ap-det").textContent()).not.toContain("{");
    await link.click();
    await landed(p);
    await p.context().close();
  }, 90_000);

  it("in the bell it opens that agent's card", async () => {
    if (!browser) return;
    const p = await page(1440);
    await p.locator("#den-ap-later").click({ timeout: 20_000 });
    await p.locator("#den-bell").click({ timeout: 20_000 });
    const row = p.locator(`[data-ap-row="${held}"]`);
    await row.locator('[data-bell="review"]').press("Enter");
    const link = row.locator("[data-ap-line] a");
    expect(await link.getAttribute("href")).toBe(CARD);
    await link.focus();
    await p.route("**/api/notifications", async (r) => {
      if (r.request().method() !== "GET") return r.continue();
      const res = await r.fetch();
      const b = (await res.json()) as { waiting: { since?: string }[] };
      for (const w of b.waiting)
        w.since = new Date(Date.now() - 3_600_000).toISOString();
      await r.fulfill({ response: res, json: b });
    });
    const rowText = () => row.textContent();
    const was = await rowText();
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    await until("the redraw", async () => (await rowText()) !== was, {
      timeout: 15_000,
    });
    expect(
      await p.evaluate(() => document.activeElement?.getAttribute("href")),
    ).toBe(CARD);
    await p.keyboard.press("Enter");
    await landed(p);
    await p.context().close();
  }, 90_000);

  it("shows each request its own lines when the link module can't load", async () => {
    if (!browser) return;
    const r = await fetch(`${s!.base}/api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json", ...denAuth(s!.stateDir) },
      body: JSON.stringify({
        action: "agent_read_allow",
        args: { agent: "ana", project: "north", path: "/var/tmp" },
      }),
    });
    expect(r.status).toBe(202);
    const p = await page(390);
    await p.route("**/card-lines.js*", (x) => x.abort());
    await p.reload();
    const det = p.locator("#den-ap-det");
    const seen: string[] = [];
    for (let i = 0; i < 2; i++) {
      await p.locator("#den-ap-review").click({ timeout: 20_000 });
      const text = (await det.textContent()) ?? "";
      const asked = /\/var\/(log|tmp)\b/.exec(text)?.[1] ?? "none";
      expect(asked).not.toBe("none");
      seen.push(asked);
      await p.locator("#den-ap-later").click();
      if (i === 0)
        await until(
          "the next request",
          async () =>
            !((await det.textContent()) ?? "").includes(`/var/${seen[0]}`),
          { timeout: 15_000 },
        );
    }
    expect([...seen].sort()).toEqual(["log", "tmp"]);
    await p.context().close();
  }, 90_000);
});
