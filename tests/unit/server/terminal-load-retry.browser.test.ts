import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Locator, Page } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

const shot = async (p: Page, name: string) => {
  const dir = process.env.DEN_SHOTS_DIR;
  if (dir) await p.screenshot({ path: path.join(dir, `${name}.png`) });
};

const PANE = "section[data-id]";

const loadLine = (pane: Locator, state: "retrying" | "failed") =>
  pane.locator(`[data-term-load="${state}"]`).getByRole("status");

async function showsOutputOf(
  pane: Locator,
  pty: AgentsPageServer["made"][number],
  marker: string,
) {
  pty.emit(`${marker}\r\n`);
  await pane
    .locator("[data-term]")
    .getByText(marker)
    .waitFor({ timeout: 20_000 });
}

async function saysKey(p: Page, line: Locator, base: string, key: string) {
  const res = await p.request.get(`${base}/i18n/en.js`);
  const text = new RegExp(
    `"${key.replace(/\./g, "\\.")}":\\s*"([^"]*)"`,
  ).exec(await res.text())?.[1];
  const parts = (text ?? "").split("{name}");
  expect(parts).toHaveLength(2);
  const [start, end] = parts;
  const said = (await line.textContent())!;
  expect(said.slice(0, start.length)).toBe(start);
  expect(said.slice(said.length - end.length)).toBe(end);
  expect(said.length).toBeGreaterThan(start.length + end.length);
}

describe.each(["chromium", "webkit"] as const)(
  "the rail's Terminal when its code fails to load, in %s (issue 128)",
  (name) => {
    let browser: Browser | null = null;
    let s: AgentsPageServer | null = null;

    beforeAll(async () => {
      try {
        const pw = await import("playwright");
        browser = await launchBrowser(pw[name]);
      } catch (err) {
        if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
        throw err;
      }
      s = await startAgentsPageServer();
    }, 90_000);

    afterAll(async () => {
      await closeBrowserSuite({ browsers: [browser], servers: [s] });
    });

    async function newTerminal(before: number) {
      await until("the new terminal's process to start", async () =>
        Boolean(s!.made.at(before)),
      );
      return s!.made.at(before)!;
    }

    async function open(file: string, broken: number) {
      const ctx = await browser!.newContext({
        viewport: { width: 1280, height: 860 },
        reducedMotion: "reduce",
      });
      await seeWhatsNew(ctx, s!.base);
      const p: Page = await ctx.newPage();
      await signInPage(p, s!.stateDir, s!.base, "/services?ws=south");
      const asked: string[] = [];
      await p.route(`**/vendor/${file}*`, async (route) => {
        asked.push(route.request().url());
        if (asked.length <= broken) return route.abort("connectionreset");
        return route.continue();
      });
      return { ctx, p, asked };
    }

    it.each(["xterm.mjs", "addon-fit.mjs", "addon-web-links.mjs"])(
      "one failed load of %s: one click still gives one terminal, with the keyboard",
      async (file) => {
        if (!browser) return;
        const { ctx, p, asked } = await open(file, 1);
        const before = s!.made.length;
        await p.locator('#den-rail [data-nav="terminal"]').click();
        const pane = p.locator(PANE);
        await showsOutputOf(pane, await newTerminal(before), "shell-is-here");
        expect(asked).toHaveLength(2);
        await p.waitForFunction(
          (sel) => Boolean(document.activeElement?.closest(sel)),
          `${PANE} [data-term]`,
          { timeout: 10_000 },
        );
        expect(await pane.count()).toBe(1);
        expect(s!.made.length).toBe(before + 1);
        s!.made.at(-1)!.exit(0);
        await ctx.close();
      },
      90_000,
    );

    it("when every load fails, it stops after the third, says so, and Retry opens the terminal", async () => {
      if (!browser) return;
      const { ctx, p, asked } = await open("xterm.mjs", 3);
      await p.clock.install();
      const before = s!.made.length;
      await p.locator('#den-rail [data-nav="terminal"]').click();
      const pane = p.locator(PANE);
      const retry = pane.locator('[data-act="retry-term"]');
      await retry.waitFor({ timeout: 20_000 });
      expect((await retry.textContent())?.trim()).toBe("Retry");
      await saysKey(p, loadLine(pane, "failed"), s!.base, "peek.noConnect");
      for (const colorScheme of ["light", "dark"] as const) {
        await p.emulateMedia({ colorScheme });
        await shot(p, `${name}-laptop-${colorScheme}-failed`);
      }
      await p.clock.runFor(30_000);
      await p.evaluate(() => fetch("/api/health").then((r) => r.text()));
      expect(asked).toHaveLength(3);
      expect(new Set(asked).size).toBe(3);
      expect(await pane.locator("[data-term]").getByRole("textbox").count()).toBe(
        0,
      );

      await retry.click();
      await showsOutputOf(pane, await newTerminal(before), "shell-is-here");
      expect(asked).toHaveLength(4);
      expect(await retry.count()).toBe(0);
      expect(await pane.count()).toBe(1);
      expect(s!.made.length).toBe(before + 1);
      s!.made.at(-1)!.exit(0);
      await ctx.close();
    }, 90_000);

    it("when Den comes back, a terminal that could not load opens by itself, with its earlier output", async () => {
      if (!browser) return;
      const { ctx, p, asked } = await open("xterm.mjs", 3);
      const denIsBack = () =>
        p.evaluate(() => {
          window.dispatchEvent(new CustomEvent("den:server-back", { detail: {} }));
        });
      const before = s!.made.length;
      await p.locator('#den-rail [data-nav="terminal"]').click();
      const pane = p.locator(PANE);
      (await newTerminal(before)).emit("said-before-it-opened\r\n");
      await loadLine(pane, "retrying").waitFor({ timeout: 20_000 });
      await denIsBack();
      await loadLine(pane, "failed").waitFor({ timeout: 20_000 });
      expect(asked).toHaveLength(3);

      await denIsBack();
      await pane
        .locator("[data-term]")
        .getByText("said-before-it-opened")
        .waitFor({ timeout: 20_000 });
      await showsOutputOf(pane, s!.made.at(before)!, "shell-is-here");
      expect(asked).toHaveLength(4);
      expect(await pane.count()).toBe(1);
      expect(s!.made.length).toBe(before + 1);
      s!.made.at(-1)!.exit(0);
      await ctx.close();
    }, 90_000);

    it.each(["light", "dark"] as const)(
      "on a phone (%s), an agent's terminal says it could not connect, and Retry can be tapped",
      async (colorScheme) => {
        if (!browser) return;
        const before = s!.made.length;
        const made = await asPerson(s!.stateDir, () =>
          fetch(`${s!.base}/api/workspaces/north/agents`, {
            method: "POST",
            headers: {
              ...denAuth(s!.stateDir),
              "content-type": "application/json",
            },
            body: JSON.stringify({ persona: "planner" }),
          }),
        );
        expect(made.status).toBe(200);
        const { agent } = (await made.json()) as {
          agent: { sessionId: string };
        };
        const id = agent.sessionId;
        expect(id).toBeTruthy();
        const pty = await newTerminal(before);
        const ctx = await browser.newContext({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
          colorScheme,
          reducedMotion: "reduce",
        });
        await seeWhatsNew(ctx, s!.base);
        const p = await ctx.newPage();
        let asked = 0;
        await p.route("**/vendor/xterm.mjs*", async (route) =>
          ++asked <= 3 ? route.abort("connectionreset") : route.continue(),
        );
        await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
        await p.locator(`#agl button[data-id="${id}"]`).tap();
        await p.locator("body[data-phone-agent]").waitFor({ timeout: 20_000 });
        const pane = p.locator(`section[data-id="${id}"]`);
        const trying = loadLine(pane, "retrying");
        const line = loadLine(pane, "failed");
        const retry = pane.locator('[data-act="retry-term"]');
        await trying.waitFor({ timeout: 20_000 });
        await saysKey(p, trying, s!.base, "peek.connecting");
        await shot(p, `${name}-phone-${colorScheme}-connecting`);
        await retry.waitFor({ timeout: 20_000 });
        await saysKey(p, line, s!.base, "peek.noConnect");
        await shot(p, `${name}-phone-${colorScheme}-failed`);
        const said = (await line.boundingBox())!;
        const button = (await retry.boundingBox())!;
        expect(said.x).toBeGreaterThanOrEqual(0);
        expect(said.x + said.width).toBeLessThanOrEqual(button.x);
        expect(button.x + button.width).toBeLessThanOrEqual(390);
        expect(button.height).toBeGreaterThanOrEqual(44);

        const reading = (on: boolean) =>
          pane.evaluate((el, v) => el.toggleAttribute("data-reading", v), on);
        await reading(true);
        expect(await retry.isVisible()).toBe(false);
        await reading(false);
        expect(await retry.isVisible()).toBe(true);

        await retry.tap();
        await showsOutputOf(pane, pty, "agent-is-here");
        expect(await retry.count()).toBe(0);
        await ctx.close();
      },
      90_000,
    );
  },
);
