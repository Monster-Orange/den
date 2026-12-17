import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  openSettingRow,
  pressFooterSave,
  settledPane,
} from "./helpers/settings-popup.js";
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
  s = await startAgentsPageServer();
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

interface AgentMode {
  agent: string;
  mode: string;
  source: string;
  running?: string;
}

function fakeServer() {
  const st = {
    mode: "edits" as string | null,
    agents: [
      { agent: "lead", mode: "edits", source: "project" },
      { agent: "scout", mode: "edits", source: "project", running: "ask" },
      { agent: "pinned", mode: "ask", source: "own", own: "ask" },
      { agent: "quiet", mode: "all", source: "own", own: "all" },
    ] as (AgentMode & { own?: string })[],
  };
  const view = () => ({
    ok: true,
    project: "north",
    mode: st.mode,
    install: null,
    agents: st.agents.map(({ own, ...a }) => {
      void own;
      return a;
    }),
    own: st.agents.filter((a) => a.source === "own").length,
  });
  const posts: unknown[] = [];
  const answer = (method: string, body: { mode?: string; follow?: true }) => {
    if (method !== "POST") return view();
    posts.push(body);
    if (body.mode !== undefined) {
      st.mode = body.mode;
      for (const a of st.agents)
        if (a.source === "project") a.mode = body.mode ?? "ask";
    }
    if (body.follow)
      for (const a of st.agents)
        if (a.source === "own") {
          a.source = "project";
          a.mode = st.mode ?? "ask";
          delete a.own;
        }
    return { ...view(), followed: [] };
  };
  return { answer, posts };
}

async function page(): Promise<{ p: Page; posts: unknown[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 375, height: 900 },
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
  const f = fakeServer();
  await p.route("**/api/workspaces/*/agent-modes", (r) =>
    r.fulfill({
      contentType: "application/json",
      body: JSON.stringify(
        f.answer(
          r.request().method(),
          (r.request().postDataJSON() ?? {}) as { mode?: string },
        ),
      ),
    }),
  );
  await signInPage(p, s!.stateDir, s!.base, "/");
  await openSettingRow(p, s!.base, "workspace.agents_mode", {
    project: "north",
  });
  await p.waitForSelector(`${LIST} li`);
  return { p, posts: f.posts };
}

const MODE = 'dialog[open] [data-entry="workspace.agents_mode|mode"]';
const LIST = 'dialog[open] [data-entry="workspace.agents_mode.agents"]';
const FOLLOW = 'dialog[open] [data-entry="workspace.agents_mode.follow"]';
const lines = (p: Page) =>
  p.$$eval(`${LIST} li > div[title]`, (els) =>
    els.map((e) => (e.textContent ?? "").trim()),
  );

describe("issue 225: Settings › Project › Agents' mode", () => {
  it("shows each agent's mode and its source; Runs as … until restarted", async () => {
    if (skip()) return;
    const { p } = await page();
    expect(await lines(p)).toEqual([
      "lead: Edits, from the project",
      "scout: Edits, from the project. Runs as Ask until restarted.",
      "pinned: Ask, from its own setting",
      "quiet: All, from its own setting",
    ]);
    expect(await p.isChecked(`${MODE} input[value="edits"]`)).toBe(true);
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);

  it("a change offers to apply to the N agents with their own setting; pressed, they follow", async () => {
    if (skip()) return;
    const { p, posts } = await page();
    await p.evaluate(() => {
      const w = window as unknown as { redrawn?: boolean };
      document.addEventListener("dn:open", () => (w.redrawn = true), {
        once: true,
      });
    });
    await p.selectOption(`${MODE} select`, "auto");
    expect(posts).toEqual([]);
    await pressFooterSave(p);
    await p.waitForFunction(
      () => (window as unknown as { redrawn?: boolean }).redrawn === true,
    );
    await settledPane(p);
    await p.waitForFunction(
      (sel) =>
        !!document.querySelector<HTMLInputElement>(
          `${sel} input[value="auto"]:checked`,
        ),
      MODE,
    );
    await p.waitForSelector(`${FOLLOW} button`, { timeout: 10_000 });
    expect(posts).toEqual([{ mode: "auto" }]);
    expect(await p.locator(`${FOLLOW} button`).count()).toBe(1);
    expect((await p.textContent(`${FOLLOW} button`))?.trim()).toBe(
      "Also apply to the 2 agents with their own setting",
    );
    await p.click(`${FOLLOW} button`);
    await p.waitForFunction((sel) => !document.querySelector(sel), FOLLOW);
    expect(posts).toEqual([{ mode: "auto" }, { follow: true }]);
    await p.waitForSelector(`${LIST} li`);
    expect(await lines(p)).toEqual([
      "lead: Auto, from the project",
      "scout: Auto, from the project. Runs as Ask until restarted.",
      "pinned: Auto, from the project",
      "quiet: Auto, from the project",
    ]);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);
});
