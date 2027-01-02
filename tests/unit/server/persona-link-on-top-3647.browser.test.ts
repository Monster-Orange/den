import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { signInPage } from "./helpers/signed-in.js";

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
  s = await startAgentsPageServer({ fresh: true });
  const file = path.join(s.stateDir, "personas", "linked.md");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    [
      "---",
      "name: linked",
      "display_name: Linked",
      "role: sde",
      "category: engineering",
      "description: Builds.",
      "runtime: den-claude",
      "model_version: latest",
      "permission_mode: ask",
      "---",
      "",
      "x-linked",
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

describe("3647: a link to one persona", () => {
  for (const width of [1280, 390])
    it(`opens its editor over Settings when Settings is slow (${width} px)`, async () => {
      if (!browser) return;
      const ctx = await browser.newContext({
        viewport: { width, height: width < 600 ? 844 : 900 },
        reducedMotion: "reduce",
      });
      const p = await ctx.newPage();
      await signInPage(p, s!.stateDir, s!.base);
      const listed = ["/api/personas", "/api/hub/personas"].map((url) =>
        p.waitForResponse((r) => new URL(r.url()).pathname === url, {
          timeout: 30_000,
        }),
      );
      await p.route("**/settings/ui/settings-widgets.css*", async (r) => {
        await Promise.all(listed);
        await p.evaluate(async () => {
          for (let i = 0; i < 3; i++)
            await (await fetch("/api/personas/linked")).text();
        });
        await r.continue();
      });
      await p.goto(`${s!.base}/settings?persona=linked#agents.personas`);
      await p.waitForSelector("dialog#dn-settings[open]", { timeout: 30_000 });
      await p.waitForSelector("dialog#pe-form-dlg[open]", { timeout: 30_000 });
      const onTop = () =>
        p.evaluate(
          () =>
            document
              .elementFromPoint(innerWidth / 2, innerHeight / 2)
              ?.closest("dialog")?.id,
        );
      expect(await onTop()).toBe("pe-form-dlg");
      expect(
        await p
          .locator("dialog#pe-form-dlg textarea")
          .evaluateAll((all) =>
            all.some((x) =>
              (x as HTMLTextAreaElement).value.includes("x-linked"),
            ),
          ),
      ).toBe(true);
      expect(new URL(p.url()).searchParams.has("persona")).toBe(false);
      await p.keyboard.press("Escape");
      await p.waitForSelector("dialog#pe-form-dlg[open]", {
        state: "detached",
      });
      expect(await onTop()).toBe("dn-settings");
      await ctx.close();
    }, 60_000);
});
