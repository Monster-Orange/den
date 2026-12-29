import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { notePolicyRun } from "../../../src/approvals/approval-routes.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { signIn } from "./helpers/signed-in.js";
import { enCatalog } from "./helpers/en-catalog.js";
import { openSettingRow, pressFooterSave } from "./helpers/settings-popup.js";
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

const { "set.ui.defaultIs": defaultIs = "?" } = enCatalog();
const DEFAULT_IS = defaultIs.replace("{value}", "");

const CELLS = [1280, 390].flatMap((width) =>
  (["light", "dark"] as const).map((theme) => ({ width, theme })),
);

describe("issue 3512: two choices on the install and project rows", () => {
  it.each(CELLS)(
    "$width $theme: the history line is in the bell, counting nothing",
    async ({ width, theme }) => {
      if (!browser || !s) return;
      notePolicyRun(
        new NotificationStore(s.stateDir),
        {
          id: "cccccccccccccccc",
          agent: "lead",
          summary: "close PR 531 on acme/notes",
          action: "pr_close",
          result: { ok: true },
        },
        "north",
      );
      for (const [id, result] of [
        ["ffffffffffffffff", { ok: true }],
        ["1111111111111111", { ok: false, error: "no such service" }],
      ] as const)
        notePolicyRun(
          new NotificationStore(s.stateDir),
          {
            id,
            agent: "lead",
            summary: "set Agents at once to 6",
            action: "setting_change",
            result,
          },
          "north",
        );
      const ctx = await browser.newContext({
        viewport: { width, height: 844 },
        colorScheme: theme,
        reducedMotion: "reduce",
        hasTouch: width === 390,
      });
      await signIn(ctx, s.stateDir, s.base);
      await seeWhatsNew(ctx, s.base);
      const p = await ctx.newPage();
      await p.goto(`${s.base}/`);
      await p.click("#den-bell");
      const pop = p.locator("#den-bell-pop");
      await pop.locator('[data-bell="updates"]').click();
      const line = pop.getByText("close PR 531 on acme/notes");
      await line.waitFor();
      expect(await pop.locator('[data-bell="all"]').count()).toBe(0);
      if (width === 390) {
        const undo = pop.getByRole("button", {
          name: enCatalog()["bell.undo"],
        });
        const heights = await undo.evaluateAll((all) =>
          all.map(
            (b) =>
              (
                b as unknown as { getBoundingClientRect(): { height: number } }
              ).getBoundingClientRect().height,
          ),
        );
        expect(heights.length).toBeGreaterThan(0);
        expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
      }
      if (process.env.SHOTS_DIR)
        await p.screenshot({
          path: `${process.env.SHOTS_DIR}/bell-${width}-${theme}.png`,
        });
      await ctx.close();
    },
  );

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
        await row.locator('[role="radiogroup"]').waitFor({ state: "attached" });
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
        if (project) expect(await row.getByText(DEFAULT_IS).count()).toBe(0);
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

  it.each(CELLS)(
    "$width $theme: a project's own choice offers Follow all projects",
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
      const key = "workspace.approvals_policy";
      let row = await openSettingRow(p, s.base, key, { project: "north" });
      if (!(await row.locator("[data-follow-all]").count())) {
        await row.locator('input[type="radio"][value="ask"]').check({
          force: true,
        });
        await pressFooterSave(p);
      }
      row = await openSettingRow(p, s.base, key, { project: "north" });
      const follow = row.locator("[data-follow-all]");
      await follow.waitFor();
      if (width === 390)
        expect((await follow.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      if (process.env.SHOTS_DIR) {
        await row.scrollIntoViewIfNeeded();
        await p.screenshot({
          path: `${process.env.SHOTS_DIR}/set-${width}-${theme}.png`,
        });
      }
      const posts: string[] = [];
      p.on("request", (r) => {
        if (r.method() === "POST") posts.push(new URL(r.url()).pathname);
      });
      const checked = row.locator('[role="radiogroup"] input:checked');
      const line = row.locator("[data-follow-line]");
      await follow.click();
      await row.locator('[data-follow-line="same"]').waitFor();
      expect(await checked.getAttribute("value")).toBe("auto");
      expect(await follow.isVisible()).toBe(false);
      expect(
        await checked.evaluate((el) => el === el.ownerDocument.activeElement),
      ).toBe(true);
      await p.locator('dialog[open] [data-dn-foot="cancel"]').click();
      const yes = await p.locator("#dn-settings").getAttribute("data-dn-yes");
      await p
        .getByRole("alertdialog")
        .getByRole("button", { name: yes! })
        .click();
      await p.getByRole("alertdialog").waitFor({ state: "detached" });
      row = await openSettingRow(p, s.base, key, { project: "north" });
      await row.locator('[data-follow-line="here"]').waitFor();
      expect(await checked.getAttribute("value")).toBe("ask");
      expect(
        await follow.evaluate((el) => {
          (el as unknown as { click(): void }).click();
          return el
            .closest("[data-dn-row]")!
            .querySelector('[role="radiogroup"] input:checked')!
            .getAttribute("value");
        }),
      ).toBe("auto");
      await row.locator('input[type="radio"][value="ask"]').check({
        force: true,
      });
      await follow.waitFor();
      expect(await line.getAttribute("data-follow-line")).toBe("here");
      await pressFooterSave(p);
      row = await openSettingRow(p, s.base, key, { project: "north" });
      await row.locator('[data-follow-line="here"]').waitFor();
      expect(await checked.getAttribute("value")).toBe("ask");
      posts.length = 0;
      await follow.click();
      await row.locator('[data-follow-line="same"]').waitFor();
      const changed = p.locator("dialog[open] [data-dn-changed]");
      await changed.locator("[data-dn-tag]").waitFor();
      await p
        .locator("dialog[open] [data-dn-removing]")
        .waitFor({ state: "detached" });
      expect(posts).toEqual([]);
      if (process.env.SHOTS_DIR)
        await p.screenshot({
          path: `${process.env.SHOTS_DIR}/unsaved-${width}-${theme}.png`,
        });
      await pressFooterSave(p);
      await follow.waitFor({ state: "detached" });
      expect(posts.length).toBeGreaterThan(0);
      await ctx.close();
    },
  );
});
