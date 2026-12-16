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

async function withAgent(launchd?: string, extra: object = {}) {
  const s = await startAgentsPageServer(launchd ? { launchd } : {});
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
    ...extra,
  });
  return { s, id: info.ref.id };
}

async function open(s: AgentsPageServer, id: string, width = 1280) {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  const p: Page = await ctx.newPage();
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${s.base}/agents?open=${id}&layout=tabs`);
  await p.waitForSelector("#agl:not([aria-busy]) button[data-id]", {
    timeout: 20_000,
  });
  return { p, errors };
}

describe("calm cards (issue 2546): mode, runtime and where it runs stay off the card", () => {
  it("a card carries no mode, no Stops at logout, no runtime; its hover names them; the open agent's bar still shows where", async () => {
    if (!browser) return;
    const { s, id } = await withAgent("Aqua");
    const { p, errors } = await open(s, id);
    const card = p.locator(`#agl button[data-id="${id}"]`);
    await card.waitFor({ timeout: 10_000 });
    for (const sel of [
      "[data-where]",
      "[data-mode]",
      "[data-mode-own]",
      "[data-mode-drift]",
      "[data-runtime]",
    ])
      expect(await card.locator(sel).count()).toBe(0);
    expect(await card.getAttribute("data-tip-where")).toBe("logout");
    expect(await card.getAttribute("data-tip-runtime")).toBeTruthy();
    expect(await card.getAttribute("title")).toBeTruthy();
    const btn = p.locator(`[data-act="where"]`);
    await btn.waitFor({ timeout: 10_000 });
    expect(await btn.getAttribute("data-where")).toBe("logout");
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("a model and a pinned persona version set for this agent are in the hover, not on the card", async () => {
    if (!browser) return;
    const { s, id } = await withAgent(undefined, {
      model: "acme-model-1",
      version: "3",
      overrides: ["model", "version"],
    });
    const { p } = await open(s, id);
    const card = p.locator(`#agl button[data-id="${id}"]`);
    await card.waitFor({ timeout: 10_000 });
    expect((await card.getAttribute("data-tip-ov"))?.split(" ")).toEqual([
      "model",
      "version",
    ]);
    expect(await card.getAttribute("title")).toContain("acme-model-1");
    expect(await card.locator("[data-ov]").count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("an agent set to auto-approve all, with no mode, keeps that in the hover", async () => {
    if (!browser) return;
    const { s, id } = await withAgent(undefined, { permission: "all" });
    const { p } = await open(s, id);
    const card = p.locator(`#agl button[data-id="${id}"]`);
    await card.waitFor({ timeout: 10_000 });
    expect(await card.getAttribute("data-tip-mode")).toBeNull();
    expect((await card.getAttribute("data-tip-ov"))?.split(" ")).toContain(
      "permission",
    );
    await p.context().close();
  }, 60_000);

  it("a host that didn't say where: no where in the hover either", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, id);
    const card = p.locator(`#agl button[data-id="${id}"]`);
    await card.waitFor({ timeout: 10_000 });
    expect(await card.getAttribute("data-tip-where")).toBeNull();
    await p.context().close();
  }, 60_000);

  it("Start agent is the one primary button; its menu holds Import, which opens the start dialog; no separate Bring in button", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const { p } = await open(s, id);
    expect(await p.locator("#ag-bring").count()).toBe(0);
    expect(
      await p.locator("#ag-start-more").getAttribute("aria-haspopup"),
    ).toBe("menu");
    await p.click("#ag-start-more");
    await p.click('[role="menu"] [role="menuitem"][data-i="0"]');
    await p.waitForSelector("#ag-dlg[open]", { timeout: 10_000 });
    await p.context().close();
  }, 60_000);

  it("on a phone the layout switch and the keyboard hint are hidden; on a wide screen both show", async () => {
    if (!browser) return;
    const { s, id } = await withAgent();
    const wide = await open(s, id, 1280);
    expect(await wide.p.locator("[data-layouts]").isVisible()).toBe(true);
    expect(await wide.p.locator("#agl-hint").isVisible()).toBe(true);
    await wide.p.context().close();
    const phone = await open(s, id, 390);
    expect(await phone.p.locator("[data-layouts]").isVisible()).toBe(false);
    expect(await phone.p.locator("#agl-hint").isVisible()).toBe(false);
    await phone.p.context().close();
  }, 60_000);
});
