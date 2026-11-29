import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

const browsers: Record<string, Browser | null> = {};
const launchErr: Record<string, unknown> = {};
let s: AgentsPageServer | null = null;
const browserFor = (engine: string): Browser | null => {
  if (launchErr[engine]) throw launchErr[engine];
  return browsers[engine] ?? null;
};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const [name, kind] of [
      ["chromium", pw.chromium],
      ["webkit", pw.webkit],
    ] as const)
      browsers[name] = await launchBrowser(kind).catch((err: unknown) => {
        if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") launchErr[name] = err;
        return null;
      });
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers), servers: [s] });
}, 60_000);

const CASES: [string, string][] = [
  ["cli.signin", "profile"],
  ["access.devices", "devices"],
  ["access.pair", "devices"],
];

describe.each(["chromium", "webkit"])(
  "an old Settings link to a row that moved to Account, in %s",
  (engine) => {
    it.each(CASES)(
      "/settings#%s opens the Account pop-up on %s with the row",
      async (row, pane) => {
        const b = browserFor(engine);
        if (!b || !s) return;
        const ctx = await b.newContext({
          viewport: { width: 1280, height: 900 },
        });
        await seeWhatsNew(ctx, s.base);
        const p = await ctx.newPage();
        await p.goto(`${s.base}/settings#${row}`);
        await p.waitForSelector(
          `dialog[data-dn-param="account"][open] section[data-dn-pane="${pane}"]:not([hidden]) [data-setting="${row}"]`,
          { timeout: 20_000 },
        );
        const q = new URL(p.url()).searchParams;
        expect(q.get("account")).toBe(pane);
        expect(q.has("settings")).toBe(false);
        expect(
          await p.locator('dialog[data-dn-param="settings"][open]').count(),
        ).toBe(0);
        await ctx.close();
      },
      60_000,
    );
  },
);
