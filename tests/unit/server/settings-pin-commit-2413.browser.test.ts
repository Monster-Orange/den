import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import * as yaml from "yaml";
import { signInPage } from "./helpers/signed-in.js";
import { denAuth } from "./helpers/den-auth.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { openSettingRow, pressFooterSave } from "./helpers/settings-popup.js";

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

const ROW = "server.pin_commit";
const FIELD = "server_agent_pin_commit";

const saved = () =>
  (
    yaml.parse(
      fs.readFileSync(
        path.join(s!.tmp, "dist", "config", "local", "user.yml"),
        "utf-8",
      ),
    ) as { server_agent?: { pin_commit?: unknown } }
  ).server_agent?.pin_commit;

async function page(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, "/");
  return p;
}

describe("the setting behind Settings' own-updates row (issue 2413)", () => {
  it("is push until set; a save writes server_agent.pin_commit; null goes back", async () => {
    if (!s) return;
    expect((await s.settingsGet())[FIELD]).toBe("push");
    expect(await s.settings({ [FIELD]: "pr" })).toBe(200);
    expect(saved()).toBe("pr");
    expect((await s.settingsGet())[FIELD]).toBe("pr");
    expect(await s.settings({ [FIELD]: "off" })).toBe(200);
    expect(saved()).toBe("off");
    expect(await s.settings({ [FIELD]: null })).toBe(200);
    expect(saved()).toBeUndefined();
    expect((await s.settingsGet())[FIELD]).toBe("push");
  });

  it("refuses a bad value, and an agent", async () => {
    if (!s) return;
    expect(await s.settings({ [FIELD]: "always" })).toBe(400);
    const r = await fetch(`${s.base}/api/settings`, {
      method: "POST",
      headers: {
        ...denAuth(s.stateDir),
        "content-type": "application/json",
        "x-den-actor": "agent",
        "x-den-mcp-agent": "agent:planner",
      },
      body: JSON.stringify({ [FIELD]: "off" }),
    });
    expect(r.status).toBe(403);
    expect(saved()).toBeUndefined();
  });
});

describe("Settings' own-updates row (issue 2413)", () => {
  it.each([
    ["en", "pin"],
    ["en", "update"],
    ["en", "commit"],
    ["es", "pin"],
    ["es", "fijar"],
    ["ja", "pin"],
    ["ja", "固定"],
  ])(
    "in %s, searching %s returns the row",
    async (lang, word) => {
      if (!browser) return;
      expect(await s!.settings({ language: lang })).toBe(200);
      const p = await page();
      await openSettingRow(p, s!.base, "server.address");
      await p.locator("dialog[open]").getByRole("searchbox").fill(word);
      await p
        .locator(`dialog[open] a[data-entry="${ROW}"]`)
        .waitFor({ timeout: 5_000 });
      await s!.settings({ language: null });
      await p.context().close();
    },
    60_000,
  );

  it.each(["pin", "update", "commit"])(
    "searching %s from another level lists its section",
    async (word) => {
      if (!browser) return;
      const p = await page();
      await p.goto(`${s!.base}/?settings=defaults`);
      const q = p.locator("dialog[open]").getByRole("searchbox");
      await q.fill(word);
      await p
        .locator('dialog[open] a[data-dn-to="den"][href*="settings=updates"]')
        .waitFor({ timeout: 5_000 });
      await p.context().close();
    },
    60_000,
  );

  it("shows three choices and no raw key, and saves the pick", async () => {
    if (!browser) return;
    const p = await page();
    const box = await openSettingRow(p, s!.base, ROW);
    await box.locator('input[type="radio"][value="push"]').waitFor();
    expect(
      await box
        .locator('input[type="radio"]')
        .evaluateAll((i) => i.map((x) => (x as HTMLInputElement).value)),
    ).toEqual(["push", "pr", "off"]);
    expect(await box.innerText()).not.toMatch(/pin_commit|server_agent/);
    const post = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/settings" &&
        r.request().method() === "POST",
    );
    await box.locator('input[type="radio"][value="pr"]').click();
    await pressFooterSave(p);
    expect((await post).status()).toBe(200);
    expect(saved()).toBe("pr");
    await p.context().close();
  }, 60_000);

  it.each(["es", "ja"])(
    "%s has its own words",
    async (lang) => {
      if (!browser) return;
      const p = await page();
      await openSettingRow(p, s!.base, ROW);
      const keys = ["", ".d", ".o.push", ".o.pr", ".o.off"].map(
        (k) => `set.server.pin_commit${k}`,
      );
      const words = () =>
        p.evaluate(
          (ks) =>
            ks.map((k) =>
              (
                window as unknown as { denShell: { t: (k: string) => string } }
              ).denShell.t(k),
            ),
          keys,
        );
      const en = await words();
      expect(await s!.settings({ language: lang })).toBe(200);
      await p.reload();
      await openSettingRow(p, s!.base, ROW);
      const there = await words();
      there.forEach((w, i) => {
        expect(w).not.toBe(keys[i]);
        expect(w).not.toBe(en[i]);
      });
      await s!.settings({ language: null });
      await p.context().close();
    },
    60_000,
  );
});
