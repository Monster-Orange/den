import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import { openSettingRow } from "./helpers/settings-popup.js";

jest.setTimeout(60_000);

const ENGINES = ["chromium", "webkit"] as const;
const browsers: Partial<Record<(typeof ENGINES)[number], Browser>> = {};
let s: AgentsPageServer | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const e of ENGINES) browsers[e] = await launchBrowser(pw[e]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

async function open(e: (typeof ENGINES)[number]): Promise<Page> {
  const ctx = await browsers[e]!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await seeWhatsNew(ctx, s!.base);
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  return ctx.newPage();
}

describe.each(ENGINES)("issue 393 in %s: Browser sign-in", (e) => {
  it("not signed in: the row has a Sign in button, and it opens the sign-in page", async () => {
    if (!browsers[e] || !s) return;
    const p = await open(e);
    const row = await openSettingRow(p, s.base, "cli.signin");
    const btn = row.locator('[data-dn-action="cli.signin|signin"]');
    await btn.waitFor({ timeout: 20_000 });
    const says = (await row.textContent()) ?? "";
    expect(says).toContain(enText("set.ui.notSignedIn"));
    expect(says).not.toMatch(/\brun\b|web login/i);
    expect(await btn.textContent()).toBe("Sign in");
    expect(
      await p.locator('[data-dn-action="cli.signin|signout"]').count(),
    ).toBe(0);

    const here = new URL(p.url());
    await btn.click();
    await p.waitForURL(/\/signin\?again=1&next=/, { timeout: 15_000 });
    const next = new URL(p.url()).searchParams.get("next");
    expect(next).toBe(here.pathname + here.search + here.hash);
    expect(new URL(next!, s.base).searchParams.get("settings")).toBe("general");
    await p.waitForSelector("#den-signin", { timeout: 15_000 });
    await p.context().close();
  });

  it("signed in: Sign out, and no Sign in", async () => {
    if (!browsers[e] || !s) return;
    const p = await open(e);
    await signInPage(p, s.stateDir, s.base, "/");
    const row = await openSettingRow(p, s.base, "cli.signin");
    await row
      .locator('[data-dn-action="cli.signin|signout"]')
      .waitFor({ timeout: 20_000 });
    expect(
      await p.locator('[data-dn-action="cli.signin|signin"]').count(),
    ).toBe(0);
    await p.context().close();
  });
});
