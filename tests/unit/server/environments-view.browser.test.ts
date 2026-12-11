import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page, Route } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
const errors: string[] = [];
let latest = "";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    distYml: "features: { releases: true }",
  });
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

async function page(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
  }, latest);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  return p;
}

const result = (repo: string, extra: Record<string, unknown>) => ({
  type: "result",
  result: {
    repo,
    service: repo,
    label: repo,
    isEntrypoint: true,
    idx: 0,
    ...extra,
  },
});
const sse = (msgs: unknown[]) =>
  msgs.map((m) => `data: ${JSON.stringify(m)}\n\n`).join("");

async function setView(scope: string): Promise<void> {
  const r = await fetch(`${s!.base}/api/scope`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...denAuth(s!.stateDir),
    },
    body: JSON.stringify({ scope }),
  });
  if (!r.ok) throw new Error(`POST /api/scope: ${r.status}`);
}
async function until(pred: () => boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe("Environments (0.4.17)", () => {
  it("every row at once, pulsing checking…; results stream into their cells; Re-check never waits; a timed-out check says so", async () => {
    if (skip()) return;
    const p = await page();
    const held: Route[] = [];
    await p.route("**/api/health/stream**", (r) => {
      held.push(r);
    });
    await p.goto(`${s!.base}/environments`);
    await p.waitForSelector('tr[data-svc="notes/notes"] [data-checking]');
    await p.waitForSelector('tr[data-svc="blog/blog"] [data-checking]');
    expect(
      await p.$eval(
        'tr[data-svc="notes/notes"] .dot.checking',
        (e) => getComputedStyle(e).animationName,
      ),
    ).toBe("env-pulse");
    expect(await p.textContent("#status")).toMatch(/^checking /);
    expect(await p.$("#org-filter")).toBeNull();
    expect(await p.textContent("#view-note")).toBe(
      "Shows all active projects, as the top bar's View. Change it there.",
    );
    expect(await p.isEnabled("#refresh")).toBe(true);
    await p.click("#refresh");
    const recheck = () =>
      held.find(
        (r) => new URL(r.request().url()).searchParams.get("refresh") === "1",
      );
    await until(() => !!recheck());
    const last = recheck()!;
    await last.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sse([
        result("notes", { ok: true, ms: 12, url: "http://localhost:1/h" }),
        result("blog", { ok: false, ms: 10_004, error: "timeout" }),
        { type: "done" },
      ]),
    });
    await p.waitForFunction(
      () =>
        !document.querySelector('tr[data-svc="notes/notes"] [data-checking]'),
    );
    expect(
      await p.textContent('tr[data-svc="notes/notes"] td[data-env="local"]'),
    ).toContain("up");
    expect(
      await p.textContent('tr[data-svc="blog/blog"] td[data-env="local"]'),
    ).toContain("timed out after 10 s");
    expect(await p.textContent("#status")).toMatch(/^checked .* 1 failing$/);
    await p.context().close();
  }, 60_000);

  it("follows the top bar's View: one workspace asks for that workspace only, and says so; Releases says the same", async () => {
    if (skip()) return;
    await setView("south");
    try {
      const p = await page();
      const asked: string[] = [];
      await p.route("**/api/health/stream**", (r) => {
        asked.push(r.request().url());
        void r.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: sse([result("blog", { ok: true, ms: 5 }), { type: "done" }]),
        });
      });
      await p.goto(`${s!.base}/environments`);
      await p.waitForSelector('tr[data-svc="blog/blog"]');
      expect(await p.$('tr[data-svc="notes/notes"]')).toBeNull();
      expect(
        asked.some((u) => new URL(u).searchParams.get("workspace") === "south"),
      ).toBe(true);
      const note =
        "Shows project south, as the top bar's View. Change it there.";
      expect(await p.textContent("#view-note")).toBe(note);
      await p.goto(`${s!.base}/release`);
      await p.waitForSelector("#view-note .view-note");
      expect(await p.textContent("#view-note")).toBe(note);
      expect(await p.$("#org-filter")).toBeNull();
      await p.context().close();
    } finally {
      await setView("all");
    }
  }, 60_000);

  it("raised no page errors", () => {
    expect(errors).toEqual([]);
  });
});
