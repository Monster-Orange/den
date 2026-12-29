import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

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
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function reportHeight(width: number, open: string, role: "alertdialog" | "dialog") {
  const ctx = await browser!.newContext({
    viewport: { width, height: 844 },
    hasTouch: width < 480,
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, "/server-agent");
  await p.getByRole("button", { name: "Start", exact: true }).waitFor();
  await p.evaluate(open);
  const report = p.getByRole(role).getByRole("button", { name: /^Report/ });
  const box = await report.boundingBox();
  await ctx.close();
  return Math.round(box!.height);
}

const CONFIRM = `import("/page-kit/ui/dialog-den.js").then((m) => {
  void m.askConfirm({ title: "Sure?", body: "x" });
})`;
const NEWS = `import("/kit/whatsnew.js").then((m) => m.openWhatsNew())`;

describe("issue 3485: Report is as tall as the other foot buttons on a phone", () => {
  for (const [name, open, role] of [
    ["Den's own confirm", CONFIRM, "alertdialog"],
    ["What's new", NEWS, "dialog"],
  ] as const) {
    it(`${name} at 390px: at least 44px`, async () => {
      if (!browser) return;
      expect(await reportHeight(390, open, role)).toBeGreaterThanOrEqual(44);
    }, 60_000);

    it(`${name} at 1280px: unchanged`, async () => {
      if (!browser) return;
      expect(await reportHeight(1280, open, role)).toBeLessThan(44);
    }, 60_000);
  }
});
