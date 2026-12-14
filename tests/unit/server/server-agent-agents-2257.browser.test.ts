import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ fresh: true });
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function page(at: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch (e) {
      void e;
    }
  }, latest);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, at);
  return p;
}

const pick = (p: Page, scope: string) =>
  p.evaluate(
    (sc) =>
      (
        window as unknown as {
          denShell?: { api?: (m: string, u: string, b: unknown) => unknown };
        }
      ).denShell?.api?.("POST", "/api/scope", { scope: sc }),
    scope,
  );

describe("issue 2257: the server agent from /agents with a project picked", () => {
  let terminal = "";

  beforeAll(async () => {
    if (!browser) return;
    const p = await page("/");
    await p.waitForSelector("#sa-pane [data-id]", { timeout: 20_000 });
    const href = await p
      .locator("#sa-open")
      .getAttribute("href", { timeout: 20_000 });
    terminal = new URL(href!, s!.base).searchParams.get("open") ?? "";
    expect(terminal).not.toBe("");
    await p.context().close();
  }, 90_000);

  it("a project picked: one entry links to /server-agent", async () => {
    if (!browser) return;
    const p = await page("/agents?project=north");
    const a = p.locator('[data-note="server-agent"] a[href="/server-agent"]');
    await a.waitFor({ timeout: 20_000 });
    expect(await a.count()).toBe(1);
    await p.context().close();
  }, 90_000);

  it("all projects: the server agent's own row, no entry", async () => {
    if (!browser) return;
    const p = await page("/agents");
    await pick(p, "all");
    await p.goto(`${s!.base}/agents`);
    await p.waitForSelector(`[data-id="${terminal}"]`, { timeout: 20_000 });
    expect(await p.locator('[data-note="server-agent"]').count()).toBe(0);
    await p.context().close();
  }, 90_000);

  it("Open in Agents with a project picked: the pane opens and stays open", async () => {
    if (!browser) return;
    const p = await page("/server-agent");
    await pick(p, "north");
    await p.goto(`${s!.base}/server-agent`);
    await p.locator("#sa-open[href]").waitFor({ timeout: 20_000 });
    await p.click("#sa-open");
    const pane = p.locator(`#agr > [data-id="${terminal}"]`);
    await pane.waitFor({ timeout: 20_000 }).catch(async (e: Error) => {
      const at = await p.evaluate(() => ({
        url: location.href,
        panes: [...document.querySelectorAll("#agr > [data-id]")].map((x) => (x as HTMLElement).dataset.id),
        rows: [...document.querySelectorAll("[data-id]")].map((x) => (x as HTMLElement).dataset.id).slice(0, 12),
        notes: [...document.querySelectorAll("[data-note]")].map((x) => (x as HTMLElement).dataset.note),
      }));
      throw new Error(`${e.message}\n${JSON.stringify(at)}`);
    });
    await p
      .locator(`#agl button[data-id="${terminal}"]`)
      .waitFor({ timeout: 20_000 });
    expect({
      pane: await pane.count(),
      project: new URL(p.url()).searchParams.get("project"),
    }).toEqual({ pane: 1, project: null });
    await p.context().close();
  }, 90_000);

  for (const [view, at, width] of [
    ["a project picked", "/agents?project=north", 1280],
    ["all projects", "/services", 1280],
    ["a phone", "/agents?project=north", 390],
  ] as const) {
    it(`the sidebar has an entry to its page: ${view}`, async () => {
      if (!browser) return;
      const p = await page(at);
      await p.setViewportSize({ width, height: 844 });
      const a = p.locator('#den-shell a[data-nav="server-agent"]');
      await a.waitFor({ state: "attached", timeout: 20_000 });
      expect(await a.getAttribute("href")).toBe("/server-agent");
      await p.context().close();
    }, 90_000);
  }

  it("no page error", () => {
    expect(errors).toEqual([]);
  });
});
