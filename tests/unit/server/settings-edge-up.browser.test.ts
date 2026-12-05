import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { shortDots } from "./helpers/short-dots.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import { openSettingRow } from "./helpers/settings-popup.js";

jest.setTimeout(60_000);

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
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

async function open(
  e: (typeof ENGINES)[number],
  edge: { up: boolean; answers: unknown[] },
): Promise<{ p: Page; posts: number[] }> {
  const ctx = await browsers[e]!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  await seeWhatsNew(ctx, s!.base);
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  const p = await ctx.newPage();
  const posts: number[] = [];
  await p.route("**/api/web/pair", (r) =>
    r.request().method() === "GET"
      ? r.fulfill({ json: { hosts: [] } })
      : r.continue(),
  );
  await p.route("**/api/edge", (r) =>
    r.fulfill({ json: { configured: true, up: edge.up } }),
  );
  await p.route("**/api/edge/up", async (r) => {
    posts.push(Date.now());
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.fulfill({ json: { ok: true, outcome: edge.answers.shift() } });
  });
  return { p, posts };
}

const dialog = (p: Page) => p.locator("dialog.bz-dlg[open]");

const UP = '[data-dn-action="access.pair|edge-up"]';
const STATUS = 'dialog[open] [data-entry="access.pair"] [role="status"]';
const OUTCOMES = {
  started: "Edge started",
  recreated:
    "Edge recreated because image: traefik:v3.7.17 → traefik@sha256:abababababab; it was unreachable for about 27 s",
  current: "Edge up to date, nothing restarted",
};

async function press(p: Page): Promise<string> {
  await shortDots(p);
  const before = (await p.locator(STATUS).textContent()) ?? "";
  await p.locator(UP).click();
  await p.locator(`${UP}[aria-busy="true"]`).waitFor({ timeout: 5000 });
  expect(await dialog(p).count()).toBe(0);
  expect(await p.locator(UP).getAttribute("aria-busy")).toBe("true");
  await p.waitForFunction(
    ([sel, was]) => {
      const t = document.querySelector(sel)?.textContent;
      return t != null && t !== was;
    },
    [STATUS, before] as const,
    { timeout: 15_000 },
  );
  return (await p.locator(STATUS).textContent()) ?? "";
}

function saysOnly(says: string, want: keyof typeof OUTCOMES) {
  expect(says).toContain(OUTCOMES[want]);
  expect(says.split(OUTCOMES[want]).length).toBe(2);
  for (const [k, t] of Object.entries(OUTCOMES))
    if (k !== want) expect([k, says.includes(t)]).toEqual([k, false]);
}

describe.each(ENGINES)("issue 395 in %s: Start the edge", (e) => {
  it("no edge hostname: a Start the edge button, no command to run; it says Edge started", async () => {
    if (!browsers[e] || !s) return;
    const { p, posts } = await open(e, {
      up: false,
      answers: [{ kind: "started", changes: [], downSeconds: null }],
    });
    const row = await openSettingRow(p, s.base, "access.pair");
    const btn = p.locator(UP);
    await btn.waitFor({ timeout: 20_000 });
    const says = (await row.textContent()) ?? "";
    expect(says).not.toMatch(/\brun\b|then [^.]*edge up/i);
    expect(says).toContain("use the button below");
    expect(await btn.textContent()).toBe(enText("set.ui.edgeStart"));

    saysOnly(await press(p), "started");
    expect(posts.length).toBe(1);
    expect(await btn.textContent()).toBe("Apply");
    await p.context().close();
  });

  it("the edge running: Apply; it says why it was recreated, or that nothing restarted", async () => {
    if (!browsers[e] || !s) return;
    const { p } = await open(e, {
      up: true,
      answers: [
        {
          kind: "recreated",
          changes: [
            {
              field: "image",
              old: "traefik:v3.7.17",
              new: "traefik@sha256:abababababab",
            },
          ],
          downSeconds: 27,
        },
        { kind: "current", changes: [], downSeconds: null },
      ],
    });
    await openSettingRow(p, s.base, "access.pair");
    const btn = p.locator(UP);
    await btn.waitFor({ timeout: 20_000 });
    await p.waitForFunction(
      (sel) => document.querySelector(sel)?.textContent === "Apply",
      UP,
      { timeout: 5000 },
    );

    saysOnly(await press(p), "recreated");
    await dialog(p).waitFor({ state: "detached", timeout: 10_000 });
    await p.locator(`${UP}:not([disabled])`).waitFor();
    saysOnly(await press(p), "current");
    await p.context().close();
  });
});
