import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { signInPage } from "./helpers/signed-in.js";
import { traceDump, tracePage } from "./helpers/page-trace.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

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
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers), servers: [s] });
});

describe.each(ENGINES)("issues 2301 and 2273 in %s: the page dump", (e) => {
  it("a shell script that cannot load is named in the dump", async () => {
    if (!browsers[e] || !s) return;
    const ctx = await browsers[e]!.newContext();
    const p = await ctx.newPage();
    const lines = tracePage(p);
    await p.route(/\/page-frame\/ui\/shell\.js/, (r) => r.abort("failed"));
    await signInPage(p, s.stateDir, s.base, "/agents").catch(() => undefined);
    await p.waitForSelector("#den-dock", { timeout: 1_500 }).then(
      () => expect("dock").toBe("absent"),
      () => undefined,
    );
    const dump = await traceDump(p, lines);
    expect(dump).toContain("requestfailed");
    expect(dump).toContain("shell.js");
    expect(dump).toContain('"dock":false');
    await ctx.close();
  });

  it("a page whose shell started says so", async () => {
    if (!browsers[e] || !s) return;
    const ctx = await browsers[e]!.newContext();
    const p = await ctx.newPage();
    const lines = tracePage(p);
    await signInPage(p, s.stateDir, s.base, "/agents").catch(() => undefined);
    await p
      .waitForSelector("#den-dock", { timeout: 20_000 })
      .catch(() => undefined);
    const dump = await traceDump(p, lines);
    expect(dump).toContain('"dock":true');
    expect(dump).toContain('"hasShell":true');
    await ctx.close();
  });
});
