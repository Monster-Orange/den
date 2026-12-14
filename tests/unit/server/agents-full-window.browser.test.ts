import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

let browser: Browser | null = null;
const servers: AgentsPageServer[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [...servers],
  });
});

async function withAgent() {
  const s = await startAgentsPageServer({});
  servers.push(s);
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:scout",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  s.seed({
    id: "scout",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: "acme-north:scout",
  });
  return { s, id: info.ref.id };
}

async function open(s: AgentsPageServer, query: string, width = 1280) {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p: Page = await ctx.newPage();
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${s.base}/agents?${query}`);
  await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
    state: "attached",
    timeout: 20_000,
  });
  return { p, errors };
}

const full = (p: Page) =>
  p.evaluate(() => document.documentElement.hasAttribute("data-agents-full"));
const focusInUrl = (p: Page) =>
  p.evaluate(() => new URLSearchParams(location.search).get("focus"));
const chromeShown = (p: Page) => p.getByRole("banner").isVisible();
const listShown = (p: Page) => p.locator("#agl").isVisible();
const fullButton = (p: Page) => p.locator('[data-act="full"]');
const share = async (p: Page) => {
  const box = (await p.locator("#agr [data-id][data-cols]").boundingBox())!;
  const view = p.viewportSize()!;
  return { w: box.width / view.width, h: box.height / view.height };
};

describe("full window (issue 2546): the open agent fills the window", () => {
  it("the button hides the top bar, side menu and list, and puts ?focus=1 in the address; the same button leaves", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p, errors } = await open(s, `open=${id}&layout=tabs`);
    await fullButton(p).waitFor({ timeout: 10_000 });
    expect(await fullButton(p).getAttribute("aria-pressed")).toBe("false");
    expect(await chromeShown(p)).toBe(true);
    expect(await p.locator("#den-rail").isVisible()).toBe(true);
    await fullButton(p).click();
    await p.waitForFunction(() =>
      document.documentElement.hasAttribute("data-agents-full"),
    );
    expect(await chromeShown(p)).toBe(false);
    expect(await p.locator("#den-rail").isVisible()).toBe(false);
    expect(await listShown(p)).toBe(false);
    expect((await share(p)).w).toBeGreaterThan(0.9);
    expect((await share(p)).h).toBeGreaterThan(0.8);
    expect(await p.locator('#agr [data-act="full"]').isVisible()).toBe(true);
    expect(await focusInUrl(p)).toBe("1");
    expect(await fullButton(p).getAttribute("aria-pressed")).toBe("true");
    await fullButton(p).click();
    await p.waitForFunction(
      () => !document.documentElement.hasAttribute("data-agents-full"),
    );
    expect(await chromeShown(p)).toBe(true);
    expect(await listShown(p)).toBe(true);
    expect(await focusInUrl(p)).toBeNull();
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("Report moves into the agent's strip in full window, and opens from there", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, `open=${id}&layout=tabs`);
    await fullButton(p).waitFor({ timeout: 10_000 });
    const inStrip = p.locator("#agr [data-cols] [data-den-report]");
    expect(await inStrip.isVisible()).toBe(false);
    await fullButton(p).click();
    await inStrip.waitFor({ state: "visible", timeout: 10_000 });
    await inStrip.click();
    await p.waitForSelector("dialog[open]", { timeout: 10_000 });
    await p.context().close();
  }, 60_000);

  it("F enters and Esc leaves; both are ignored while a dialog is open; Back leaves", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, `open=${id}&layout=tabs`);
    await fullButton(p).waitFor({ timeout: 10_000 });
    await p.locator("#ag-h").click();
    await p.keyboard.press("f");
    await p.waitForFunction(() =>
      document.documentElement.hasAttribute("data-agents-full"),
    );
    await p.keyboard.press("Escape");
    await p.waitForFunction(
      () => !document.documentElement.hasAttribute("data-agents-full"),
    );
    await p.keyboard.press("F");
    await p.waitForFunction(() =>
      document.documentElement.hasAttribute("data-agents-full"),
    );
    await p.goBack();
    await p.waitForFunction(
      () => !document.documentElement.hasAttribute("data-agents-full"),
    );
    await p.click("#ag-start");
    await p.waitForSelector("#ag-dlg[open]");
    await p.keyboard.press("f");
    expect(await full(p)).toBe(false);
    await p.context().close();
  }, 60_000);

  it("typing f in a text field types it and leaves the window alone", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, `open=${id}&layout=tabs`);
    await fullButton(p).waitFor({ timeout: 10_000 });
    await p.evaluate(() => {
      const field = document.createElement("input");
      field.id = "typed-here";
      document.body.prepend(field);
      field.focus();
    });
    await p.keyboard.press("f");
    expect(await p.locator("#typed-here").inputValue()).toBe("f");
    expect(await full(p)).toBe(false);
    await p.context().close();
  }, 60_000);

  it("with a dialog open, F and Esc act on the dialog and full window stays", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, `open=${id}&layout=tabs`);
    await fullButton(p).waitFor({ timeout: 10_000 });
    await fullButton(p).click();
    const report = p.locator("#agr [data-cols] [data-den-report]");
    await report.waitFor({ state: "visible", timeout: 10_000 });
    await report.click();
    await p.waitForSelector("dialog[open]", { timeout: 10_000 });
    await p.evaluate(() => (document.activeElement as HTMLElement).blur());
    await p.keyboard.press("f");
    expect(await full(p)).toBe(true);
    await p.keyboard.press("Escape");
    await p.waitForSelector("dialog[open]", { state: "detached" });
    expect(await full(p)).toBe(true);
    await p.context().close();
  }, 60_000);

  it("it is remembered for you, and ?focus=1 opens it; with no agent open it hides nothing", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, `open=${id}&layout=tabs&focus=1`);
    await p.waitForFunction(() =>
      document.documentElement.hasAttribute("data-agents-full"),
    );
    await p.goto(`${s.base}/agents?open=${id}&layout=tabs`);
    await p.waitForFunction(() =>
      document.documentElement.hasAttribute("data-agents-full"),
    );
    await fullButton(p).click();
    await p.waitForFunction(
      () => !document.documentElement.hasAttribute("data-agents-full"),
    );
    await p.goto(`${s.base}/agents?open=${id}&layout=tabs`);
    await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
      state: "attached",
    });
    expect(await full(p)).toBe(false);
    await p.goto(`${s.base}/agents?focus=1`);
    await p.waitForSelector("#agl:not([aria-busy])");
    expect(await chromeShown(p)).toBe(true);
    expect(await listShown(p)).toBe(true);
    await p.context().close();
  }, 60_000);

  it("on a phone the button is there and the window fills", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, `open=${id}&layout=tabs`, 390);
    await fullButton(p).waitFor({ timeout: 10_000 });
    await fullButton(p).click();
    await p.waitForFunction(() =>
      document.documentElement.hasAttribute("data-agents-full"),
    );
    expect(await chromeShown(p)).toBe(false);
    expect((await share(p)).w).toBeGreaterThan(0.85);
    expect((await share(p)).h).toBeGreaterThan(0.8);
    await p.context().close();
  }, 60_000);
});
