import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Route } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { loadPty } from "../../../src/sessions/pty.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
const PTY = loadPty().available;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

describe("issue 2224: Remove with its pane's first dial still to come", () => {
  async function removeBeforeDial(id: string, refused: boolean) {
    const before = s!.made.length;
    const host = await connectHost(sessionPaths(s!.stateDir).socket);
    const info = await host.start({
      name: `acme-north:${id}`,
      cwd: s!.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    host.close();
    s!.made[before].exit(3);
    s!.seed({
      id,
      persona: "reviewer",
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-north:${id}`,
      resumeToken: `88888888-8888-4888-8888-8888888888${refused ? "01" : "02"}`,
    });
    const ctx = await browser!.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
    });
    const latest = (
      (await (await fetch(`${s!.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version;
    await ctx.addInitScript((v) => {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v ?? "");
    }, latest);
    const p = await ctx.newPage();
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    const dials: string[] = [];
    p.on("websocket", (w) => {
      if (w.url().includes(`/api/sessions/${info.ref.id}/io`))
        dials.push(w.url());
    });
    await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
    const row = p.locator(`#agl .agst[data-agent="${id}"]`);
    await row.waitFor({ state: "attached", timeout: 20_000 });
    const group = p.locator("#agl details[data-stopped]");
    if ((await group.getAttribute("open")) === null)
      await group.locator("summary").click();
    const held: Route[] = [];
    await p.route("**/api/session", (r) => void held.push(r));
    await row.locator(".agr").click();
    await p.locator('.den-agd [data-agd="open"]').click();
    await p.locator(".pane .bar2", { hasText: id }).first().waitFor();
    for (let i = 0; i < 100 && !held.length; i++) await p.waitForTimeout(100);
    expect([held.length > 0, dials.length]).toEqual([true, 0]);

    await p.route(`**/agents/${id}/remove`, async (r) => {
      const done = refused ? null : await r.fetch();
      await p.unroute("**/api/session");
      await Promise.all(held.splice(0).map((h) => h.continue()));
      await p.waitForTimeout(1500);
      if (done) await r.fulfill({ response: done });
      else await r.fulfill({ status: 500, json: { ok: false, error: "no" } });
    });
    await row.locator('[data-act="row-more"]').click();
    await p
      .locator('.den-pop[role="menu"] .den-mi', { hasText: "Remove" })
      .click();
    if (refused)
      for (let i = 0; i < 100 && !dials.length; i++)
        await p.waitForTimeout(100);
    else await row.waitFor({ state: "detached" });
    await p.waitForTimeout(500);
    await ctx.close();
    return { dials: dials.length, errors };
  }

  it("dials no session the server has just removed", async () => {
    if (!browser || !PTY) return;
    expect(await removeBeforeDial("ender", false)).toEqual({
      dials: 0,
      errors: [],
    });
  }, 60_000);

  it("dials again when the Remove is refused", async () => {
    if (!browser || !PTY) return;
    expect((await removeBeforeDial("stayer", true)).dials).toBe(1);
  }, 60_000);
});
