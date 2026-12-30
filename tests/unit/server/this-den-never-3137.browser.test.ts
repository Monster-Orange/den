import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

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
  s = await startAgentsPageServer({ serverAgent: "never" });
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(path: string, width: number): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 844 },
    reducedMotion: "reduce",
  });
  await seeWhatsNew(ctx, s!.base);
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, path);
  return p;
}

const CASES = [
  ["the Agents row", "/agents", '#agl [data-state="never"]'],
  ["the agent's page", "/server-agent", '[data-note="never"]'],
] as const;

describe("3137: the Den agent never started", () => {
  it("the Agents row is a row, with no box drawn round it", async () => {
    if (!browser) return;
    const p = await open("/agents", 1280);
    await p.waitForSelector('#agl [data-state="never"]');
    expect(
      await p.$eval(
        '#agl [data-state="never"]',
        (e) => getComputedStyle(e).borderRightStyle,
      ),
    ).toBe("none");
    await p.context().close();
  }, 60_000);

  it("the Agents row has the empty state ring, and no menu with nothing in it", async () => {
    if (!browser) return;
    const p = await open("/agents", 1280);
    const row = p.locator('#agl [data-state="never"]');
    await row.waitFor();
    expect(await row.locator("[data-ring]").count()).toBe(1);
    const ring = await row.locator("[data-ring]").evaluate((e) => {
      const c = getComputedStyle(e);
      return { fill: c.backgroundColor, edge: c.boxShadow };
    });
    expect(ring.fill).toBe("rgba(0, 0, 0, 0)");
    expect(ring.edge).toContain("inset");
    expect(await row.locator('[data-act="row-more"]').count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("with no other agents, the header and the empty line speak of the projects", async () => {
    if (!browser) return;
    const p = await open("/agents", 1280);
    await p.waitForSelector('#agl [data-state="never"]');
    const t = (k: string) =>
      p.evaluate(
        (key) =>
          (
            window as unknown as { denShell: { t: (k: string) => string } }
          ).denShell.t(key),
        k,
      );
    expect(await p.locator("#agl [data-none] p").textContent()).toBe(
      await t("ag.none.projects"),
    );
    expect(await p.locator("#ag-count").textContent()).toBe(
      await t("ag.sub.noneInProjects"),
    );
    await p.context().close();
  }, 60_000);

  it("with the Den agent started and no other agents, the usual empty words show", async () => {
    if (!browser) return;
    const p = await open("/agents", 1280);
    await p.route("**/api/server-agent", async (route) => {
      const real = await route.fetch();
      await route.fulfill({
        response: real,
        json: { ...(await real.json()), state: "idle" },
      });
    });
    const answered = p.waitForResponse("**/api/server-agent");
    await p.reload();
    await answered;
    await p.waitForSelector("#agl [data-none]");
    await p.locator('#agl [data-state="never"]').waitFor({ state: "detached" });
    const t = (key: string) =>
      p.evaluate(
        (k) =>
          (
            window as unknown as { denShell: { t: (k: string) => string } }
          ).denShell.t(k),
        key,
      );
    expect(await p.locator("#agl [data-none]").textContent()).not.toBe(
      await t("ag.none.projects"),
    );
    expect(await p.locator("#ag-count").textContent()).not.toBe(
      await t("ag.sub.noneInProjects"),
    );
    await p.context().close();
  }, 60_000);

  for (const [name, path, box] of CASES) {
    it(`${name}: Start is 44 px high on a phone`, async () => {
      if (!browser) return;
      const p = await open(path, 390);
      const b = (await p.locator(`${box} button`).boundingBox())!;
      expect(b.height).toBeGreaterThanOrEqual(44);
      await p.context().close();
    }, 60_000);

    it(`${name}: Start is at the right of its box`, async () => {
      if (!browser) return;
      const p = await open(path, 1280);
      const outer = (await p.locator(box).boundingBox())!;
      const b = (await p.locator(`${box} button`).boundingBox())!;
      expect(outer.x + outer.width - (b.x + b.width)).toBeLessThanOrEqual(24);
      await p.context().close();
    }, 60_000);
  }
});
