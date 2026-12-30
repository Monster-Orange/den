import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import type { Browser } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import { openSettingRow, pressFooterSave } from "./helpers/settings-popup.js";

jest.setTimeout(120_000);

const SHOTS = process.env.DEN_EDGE_ROW_SHOTS;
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
  await closeBrowserSuite({ browsers: Object.values(browsers), servers: [s] });
});

const SIZES = [
  ["laptop", { width: 1280, height: 900 }],
  ["phone", { width: 390, height: 844 }],
] as const;

describe.each(ENGINES)("issue 2744 in %s: the shared edge server row", (e) => {
  it.each(
    SIZES.flatMap(([n, v]) => ["light", "dark"].map((m) => [n, m, v] as const)),
  )("%s %s: Never is picked and saved", async (name, mode, viewport) => {
    if (!browsers[e] || !s) return;
    expect(await s.settings({ edge_server: "auto" })).toBe(200);
    const ctx = await browsers[e]!.newContext({
      viewport,
      colorScheme: mode as "light" | "dark",
      reducedMotion: "reduce",
      hasTouch: name === "phone",
    });
    await signIn(ctx, s.stateDir, s.base);
    await seeWhatsNew(ctx, s.base);
    const p = await ctx.newPage();
    const row = await openSettingRow(p, s.base, "server.edge_server");
    const radios = row.locator('input[type="radio"]');
    await row.locator('input[value="off"]').waitFor();
    expect(await radios.count()).toBe(2);
    expect(await row.locator('input[value="auto"]').isChecked()).toBe(true);
    const shot = async (step: string) => {
      if (!SHOTS || e !== "chromium") return;
      fs.mkdirSync(SHOTS, { recursive: true });
      await row.scrollIntoViewIfNeeded();
      await p.screenshot({
        path: path.join(SHOTS, `${name}-${mode}-${step}.png`),
      });
    };
    await shot("1-before");
    await row.locator('label:has(input[value="off"])').click();
    const saved = p.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        (r.request().postData() ?? "").includes("edge_server"),
    );
    await pressFooterSave(p);
    expect((await saved).status()).toBe(200);
    await p.waitForFunction(
      () =>
        !document.querySelector("den-busy") &&
        !!document.querySelector(
          'dialog[open] [data-dn-foot="save"]:disabled',
        ) &&
        !!document.querySelector(
          'dialog[open] input[value="off"]:checked:enabled',
        ),
      undefined,
      { timeout: 15_000 },
    );
    expect((await s.settingsGet()).edge_server).toBe("off");
    await shot("2-after");
    await ctx.close();
  });
});
