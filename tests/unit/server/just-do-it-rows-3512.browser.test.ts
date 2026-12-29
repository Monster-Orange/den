import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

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
  s = await startAgentsPageServer({
    userYml: "approvals:\n  policy: notify\n",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: s ? [s] : [] });
});

const CELLS = [1280, 390].flatMap((width) =>
  (["light", "dark"] as const).map((theme) => ({ width, theme })),
);

describe("issue 3512: two choices on the install and project rows", () => {
  it.each(CELLS)(
    "$width $theme: a stored notify shows Just do it (auto), of two choices",
    async ({ width, theme }) => {
      if (!browser || !s) return;
      const ctx = await browser.newContext({
        viewport: { width, height: 844 },
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      await signIn(ctx, s.stateDir, s.base);
      await seeWhatsNew(ctx, s.base);
      const p = await ctx.newPage();
      for (const [key, project] of [
        ["agents.approvals_policy", undefined],
        ["workspace.approvals_policy", "north"],
      ] as const) {
        const row = await openSettingRow(p, s.base, key, { project });
        const radios = row.locator('[role="radiogroup"] input[type="radio"]');
        await radios.first().waitFor({ state: "attached" });
        const values = await radios.evaluateAll((all) =>
          all.map((r) => (r as unknown as { value: string }).value),
        );
        expect([key, [...values].sort()]).toEqual([key, ["ask", "auto"]]);
        expect(
          await row
            .locator('[role="radiogroup"] input:checked')
            .getAttribute("value"),
        ).toBe("auto");
        if (project)
          expect(await row.locator("[data-follow-all]").count()).toBe(0);
        if (process.env.SHOTS_DIR) {
          await row.scrollIntoViewIfNeeded();
          await p.screenshot({
            path: `${process.env.SHOTS_DIR}/${key}-${width}-${theme}.png`,
          });
        }
      }
      await ctx.close();
    },
  );
});
