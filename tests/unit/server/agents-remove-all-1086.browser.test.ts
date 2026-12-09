import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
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

const NORTH = ["scout", "keeper", "lookout"];
const BUTTON = '#agl [data-act="remove-stopped"]';

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:runner",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  s.seed({
    id: "runner",
    persona: "planner",
    workspace: "north",
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: "acme-north:runner",
  });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

function seedStopped(workspace: string, ids: string[]): void {
  for (const id of ids)
    s!.seed({
      id,
      persona: "reviewer",
      workspace,
      stoppedAt: "2026-11-06T10:00:00.000Z",
    });
}

const kept = (id: string) =>
  fs.existsSync(path.join(s!.stateDir, "agents", `${id}.json`));

async function open(query: string, width = 1280): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      globalThis.localStorage?.setItem(k, v);
  }, latest);
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, `/agents${query}`);
  await p.waitForSelector('#agl [data-id][data-kind="agent"]', {
    state: "attached",
    timeout: 20_000,
  });
  return p;
}

function removals(p: Page): string[] {
  const seen: string[] = [];
  p.on("request", (r) => {
    const m = /\/api\/workspaces\/([^/]+)\/agents\/([^/]+)\/remove$/.exec(
      new URL(r.url()).pathname,
    );
    if (m) seen.push(`${m[1]}/${m[2]}`);
  });
  return seen;
}

const dialogs = (p: Page) => p.locator("dialog[open]");
const left = (p: Page) => p.locator("[data-toasts] [data-toast]:has(li)");
const UNDO = '[data-toasts] [data-toast-btn="undo"]';
const gone = (p: Page) =>
  p.waitForSelector("#agl [data-stopped]", {
    state: "detached",
    timeout: 20_000,
  });

describe("Remove all stopped (issue 1086)", () => {
  it("one project: the button counts it, one press removes exactly its stopped agents, and Undo restores them", async () => {
    if (!browser) return;
    seedStopped("north", NORTH);
    seedStopped("south", ["night"]);
    const p = await open("?ws=north");
    const sent = removals(p);
    const button = p.locator(BUTTON);
    expect(await button.getAttribute("data-n")).toBe("3");
    expect(await button.textContent()).toContain("(3)");
    await button.click();
    await gone(p);
    expect(await dialogs(p).count()).toBe(0);
    expect([...sent].sort()).toEqual(NORTH.map((i) => `north/${i}`).sort());
    expect(NORTH.map(kept)).toEqual([false, false, false]);
    expect([kept("runner"), kept("night")]).toEqual([true, true]);
    expect(await button.count()).toBe(0);
    const back = p.waitForResponse("**/api/agents/restore");
    await p.locator(UNDO).click();
    expect((await back).request().postDataJSON()).toEqual({
      agents: expect.arrayContaining(NORTH),
    });
    expect(NORTH.map(kept)).toEqual([true, true, true]);
    await p.context().close();
  }, 60_000);

  it("all projects: it counts and removes every project's stopped agents", async () => {
    if (!browser) return;
    seedStopped("north", NORTH);
    seedStopped("south", ["night"]);
    const p = await open("");
    const sent = removals(p);
    expect(await p.locator(BUTTON).getAttribute("data-n")).toBe("4");
    await p.locator(BUTTON).click();
    await gone(p);
    expect(await dialogs(p).count()).toBe(0);
    expect([...sent].sort()).toEqual(
      [...NORTH.map((i) => `north/${i}`), "south/night"].sort(),
    );
    expect([kept("runner"), kept("night")]).toEqual([true, false]);
    await p.context().close();
  }, 60_000);

  it("one that fails is named with its reason, and the rest still go", async () => {
    if (!browser) return;
    seedStopped("north", NORTH);
    const p = await open("?ws=north");
    await p.route("**/agents/keeper/remove", (r) =>
      r.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ ok: false, error: "E_PROBE_1086" }),
      }),
    );
    await p.locator(BUTTON).click();
    const told = left(p).locator("[data-failed]");
    await told.waitFor({ timeout: 20_000 });
    expect(await dialogs(p).count()).toBe(0);
    expect(await left(p).locator('[data-toast-btn="close"]').count()).toBe(1);
    expect(await told.getAttribute("data-failed")).toBe("keeper");
    expect(await told.textContent()).toContain("E_PROBE_1086");
    expect(NORTH.map(kept)).toEqual([false, true, false]);
    expect(await p.locator(BUTTON).getAttribute("data-n")).toBe("1");
    await p.context().close();
  }, 60_000);

  it("an agent with a held write is not counted, not sent, and is named", async () => {
    if (!browser) return;
    seedStopped("north", NORTH);
    const p = await open("?ws=north");
    await p.route("**/api/sessions*", async (r) => {
      const res = await r.fetch();
      const json = (await res.json()) as {
        sessions: { agent?: string; removeBlockers?: string[] }[];
      };
      for (const row of json.sessions)
        if (row.agent === "keeper") row.removeBlockers = ["held_write"];
      await r.fulfill({ response: res, json });
    });
    const sent = removals(p);
    await p.goto(`${s!.base}/agents?ws=north`);
    const button = p.locator(BUTTON);
    await p.waitForSelector(`${BUTTON}[data-n="2"]`);
    await button.click();
    const told = left(p).locator("[data-skipped]");
    await told.waitFor({ timeout: 20_000 });
    expect(await dialogs(p).count()).toBe(0);
    expect(await told.getAttribute("data-skipped")).toBe("keeper");
    expect(await told.getAttribute("data-why")).toBe("held_write");
    expect([...sent].sort()).toEqual(["north/lookout", "north/scout"]);
    expect(NORTH.map(kept)).toEqual([false, true, false]);
    await p.context().close();
  }, 60_000);
});
