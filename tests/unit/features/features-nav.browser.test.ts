import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let on: AgentsPageServer | null = null;
let off: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  off = await startAgentsPageServer();
  on = await startAgentsPageServer({
    distYml: "features:\n  verify: true\n  releases: true",
  });
}, 180_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [on, off] });
}, 90_000);

async function nav(s: AgentsPageServer) {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page: Page = await ctx.newPage();
  const settled = page.waitForResponse((r) =>
    r.url().endsWith("/api/settings"),
  );
  await signInPage(page, s.stateDir, s.base, "/agents");
  await settled;
  await page.waitForSelector('#den-shell a[href="/environments"]');
  const count = (href: string) =>
    page
      .locator("#den-shell")
      .getByRole("link")
      .and(page.locator(`a[href="${href}"]`))
      .count();
  const listed = await page.evaluate(() =>
    (
      window as unknown as { denShell: { orderedNav(): { id: string }[] } }
    ).denShell
      .orderedNav()
      .map((p) => p.id),
  );
  const shell = page.locator("#den-shell");
  const result = {
    group: await shell
      .locator('[role="group"][aria-labelledby="den-gh-verify"]')
      .count(),
    tests: await shell.locator('[data-nav="tests"]').count(),
    verify: await count("/verify"),
    release: await count("/release"),
    listed,
  };
  await ctx.close();
  return result;
}

describe("issue 2486: the nav", () => {
  it("off: no Verify group, Tests or Releases link, nor a nav-order entry", async () => {
    if (!browser) return;
    const n = await nav(off!);
    expect([n.group, n.tests, n.verify, n.release]).toEqual([0, 0, 0, 0]);
    expect(n.listed).not.toContain("verify");
    expect(n.listed).not.toContain("release");
    expect(n.listed).not.toContain("tests");
  }, 60_000);

  it("on: both links are there", async () => {
    if (!browser) return;
    const n = await nav(on!);
    expect(n.group).toBeGreaterThan(0);
    expect(n.tests).toBeGreaterThan(0);
    expect(n.verify).toBeGreaterThan(0);
    expect(n.release).toBeGreaterThan(0);
    expect(n.listed).toEqual(
      expect.arrayContaining(["verify", "tests", "release"]),
    );
  }, 60_000);
});
