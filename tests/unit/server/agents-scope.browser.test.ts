import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
let latest = "";
const errors: string[] = [];
const STOPPED_AT = "2026-11-06T10:00:00.000Z";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ inactive: ["west"] });
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
  s.seed({
    id: "scout",
    persona: "reviewer",
    workspace: "north",
    resumeToken: "77777777-7777-4777-8777-777777777777",
    stoppedAt: STOPPED_AT,
  });
  s.seed({
    id: "drifter",
    persona: "devops",
    workspace: "west",
    resumeToken: "88888888-8888-4888-8888-888888888888",
    stoppedAt: STOPPED_AT,
  });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

async function open(ws: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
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
  await signInPage(p, s!.stateDir, s!.base, `/agents?ws=${ws}`);
  await p.waitForSelector("#agl:not([aria-busy]) .agnote, #agl .none", {
    timeout: 20_000,
  });
  return p;
}

const note = (p: Page) => p.locator('#agl .agnote[data-note="inactive"]');
const listed = (p: Page) =>
  p
    .locator("#agl div[data-state][data-ws], #agl button[data-id][data-kind]")
    .evaluateAll((els) =>
      els
        .filter(
          (e) =>
            e.matches("div[data-state][data-ws]") ||
            !e.closest("div[data-state][data-ws]"),
        )
        .map(
          (e) =>
            `${((e.closest("div[data-state][data-ws]") ?? e.closest("[data-ws]")) as HTMLElement | null)?.dataset.ws}/${(e as HTMLElement).dataset.agent ?? (e as HTMLElement).dataset.id}`,
        ),
    );

describe("?ws= for a workspace that isn't active", () => {
  it("says so in one line, lists only that workspace, and Remove all stopped takes exactly it", async () => {
    if (skip()) return;
    const p = await open("west");
    await note(p).waitFor();
    expect((await note(p).textContent())?.replace(/\s+/g, " ").trim()).toBe(
      "Project west isn't active · Switch to west",
    );
    expect(await listed(p)).toEqual(["west/drifter"]);
    expect(await p.locator("#ag-start").isVisible()).toBe(true);
    const req = p.waitForRequest((r) =>
      new URL(r.url()).pathname.endsWith("/remove"),
    );
    await p.locator('#agl [data-act="remove-stopped"]').click();
    await p.locator('dialog[open] [data-dk="ok"]').click();
    expect(new URL((await req).url()).pathname).toBe(
      "/api/workspaces/west/agents/drifter/remove",
    );
    await p.locator('#agl .agst[data-agent="drifter"]').waitFor({
      state: "detached",
    });
    expect(fs.existsSync(path.join(s!.stateDir, "agents", "scout.json"))).toBe(
      true,
    );
    await p.context().close();
  }, 60_000);

  it("a workspace no one has: the same line, and an empty list", async () => {
    if (skip()) return;
    const p = await open("nowhere");
    await note(p).waitFor();
    expect((await note(p).textContent())?.replace(/\s+/g, " ").trim()).toBe(
      "Project nowhere isn't active (no project has that name)",
    );
    expect(await note(p).locator("button").count()).toBe(0);
    expect(await listed(p)).toEqual([]);
    expect(await p.locator('#agl [data-act="remove-stopped"]').count()).toBe(0);
    expect(await p.locator("#ag-start").isHidden()).toBe(true);
    await p.context().close();
  }, 60_000);

  it("Switch to west makes it active and views it, as the top bar's switch does", async () => {
    if (skip()) return;
    const p = await open("west");
    const posts: Array<{ path: string; body: unknown }> = [];
    p.on("request", (r) => {
      const u = new URL(r.url()).pathname;
      if (
        r.method() === "POST" &&
        (u === "/api/workspaces" || u === "/api/scope")
      )
        posts.push({ path: u, body: r.postDataJSON() });
    });
    const reloaded = p.waitForEvent("load");
    await note(p).getByRole("button", { name: "Switch to west" }).click();
    await reloaded;
    expect(posts).toEqual([
      { path: "/api/workspaces", body: { name: "west", action: "activate" } },
      { path: "/api/scope", body: { scope: "west" } },
    ]);
    await p.waitForSelector("#agl:not([aria-busy])");
    await p.waitForFunction(
      () => !document.querySelector('#agl .agnote[data-note="inactive"]'),
    );
    await p.context().close();
    expect(errors).toEqual([]);
  }, 60_000);
});
