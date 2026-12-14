import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { Browser } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { openMore } from "./helpers/settings-popup.js";

jest.setTimeout(60_000);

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
  s = await startAgentsPageServer({ userYml: "secrets:\n  provider: none\n" });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

describe("no secrets store: the sign-in token field says so", () => {
  it("before any paste: the no-store words, Save and the field off, and nothing is sent", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    await p.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const st = document.createElement("style");
        st.textContent = "#cl-overlay{display:none!important}";
        document.head.appendChild(st);
      });
    });
    const posts: number[] = [];
    p.on("response", (r) => {
      if (r.url().endsWith("/api/agents/signin-token")) posts.push(r.status());
    });
    await signInPage(p, s!.stateDir, s!.base, "/?settings=agents.keep_running");
    const note = p.locator('[data-entry="agents.keep_running.nostore"]');
    await openMore(p);
    await note.waitFor();
    await expect(note.isVisible()).resolves.toBe(true);
    expect(await note.textContent()).toBe(
      await p.evaluate(() =>
        (
          window as unknown as { denShell: { t: (k: string) => string } }
        ).denShell.t("keep.noStore"),
      ),
    );
    expect(
      await p.locator('form[data-den-act="agents.keep_running|token"]').count(),
    ).toBe(0);
    expect(
      await p
        .locator('[data-entry^="agents.keep_running"] input[name="token"]')
        .count(),
    ).toBe(0);
    expect(JSON.stringify(await s!.settingsGet())).toMatch(
      /"agent_signin":\{[^}]*"no_store":true/,
    );
    expect(
      await p.locator('[data-dn-action="agents.keep_running|clear"]').count(),
    ).toBe(0);
    const row = p.locator('[data-entry="agents.keep_running.token"]');
    const said = (await row.textContent()) ?? "";
    expect(said).toMatch(/secrets\.provider/);
    expect(said).not.toMatch(/will not be able to sign in/);
    expect(posts).toEqual([]);
    await ctx.close();
  });
});
