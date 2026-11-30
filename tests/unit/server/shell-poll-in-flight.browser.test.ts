import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { Browser, Page, Route } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

jest.setTimeout(180_000);

const ENGINES = ["chromium", "webkit"] as const;
type Engine = (typeof ENGINES)[number];
const browsers: Partial<Record<Engine, Browser>> = {};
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
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

async function signedInPage(e: Engine): Promise<Page> {
  const ctx = await browsers[e]!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  return ctx.newPage();
}

async function watch(
  e: Engine,
  path: string,
  answer: (r: Route) => Promise<void> | void,
): Promise<{ p: Page; asks: () => number }> {
  const p = await signedInPage(e);
  let n = 0;
  await p.route(`**${path}*`, async (r) => {
    n++;
    await answer(r);
  });
  await p.goto(`${s!.base}/agents`, { waitUntil: "load" });
  return { p, asks: () => n };
}

const refuse = (r: Route) =>
  r.fulfill({
    status: 403,
    contentType: "application/json",
    body: JSON.stringify({ ok: false, code: "fixture_scope" }),
  });

for (const e of ENGINES)
  describe(`the shell's 3 s polls (${e})`, () => {
    for (const route of ["/api/web/waiting", "/api/approvals"])
      it(`${route}: no new ask while the last is still open`, async () => {
        if (!browsers[e]) return;
        const held: Route[] = [];
        const { p, asks } = await watch(e, route, (r) => {
          held.push(r);
        });
        await p.waitForTimeout(10_000);
        expect(asks()).toBe(1);
        for (const r of held) await r.abort().catch(() => undefined);
        await p.context().close();
      });

    it("refused reads are read in full: the page settles", async () => {
      if (!browsers[e]) return;
      const p = await signedInPage(e);
      for (const path of [
        "/api/web/waiting",
        "/api/web/sessions",
        "/api/web/fixture-person",
        "/api/web/owner",
        "/api/web/pair",
        "/api/sessions/helpers",
      ])
        await p.route(`**${path}*`, (r) =>
          r.continue({ url: `${s!.base}/api/no-such-route` }),
        );
      const open = new Set<string>();
      const key = (r: { method(): string; url(): string }) =>
        `${r.method()} ${new URL(r.url()).pathname}`;
      p.on("request", (r) => open.add(key(r)));
      p.on("requestfinished", (r) => open.delete(key(r)));
      p.on("requestfailed", (r) => open.delete(key(r)));
      for (const page of ["/settings", "/agents"]) {
        await p.goto(`${s!.base}${page}`, { waitUntil: "load" });
        let settles = true;
        await p
          .waitForLoadState("networkidle", { timeout: 15_000 })
          .catch(() => (settles = false));
        expect({ page, settles, open: settles ? [] : [...open] }).toEqual({
          page,
          settles: true,
          open: [],
        });
      }
      await p.context().close();
    });

    it("/api/web/waiting: a refusal stops it for the page", async () => {
      if (!browsers[e]) return;
      const { p, asks } = await watch(e, "/api/web/waiting", refuse);
      await p.waitForTimeout(10_000);
      expect(asks()).toBe(1);
      await p.context().close();
    });
  });
