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

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  s.seed({
    id: "north-agent",
    persona: "planner",
    workspace: "north",
    startedAt: "2026-11-13T09:00:00.000Z",
    stoppedAt: "2026-11-13T09:00:30.000Z",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(
  width: number,
  running: boolean,
  by = "project",
  pinned = false,
): Promise<Page> {
  const ctx = await browser!.newContext({ viewport: { width, height: 800 } });
  const p = await ctx.newPage();
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  if (running)
    await p.route("**/api/sessions*", async (r) => {
      const res = await r.fetch();
      const body = await res.json();
      for (const row of body.sessions ?? [])
        if (row.agent === "north-agent")
          Object.assign(row, {
            state: "running",
            stoppedAt: null,
            ...(pinned ? { pinned: true, pin: 1 } : {}),
          });
      await r.fulfill({ response: res, json: body });
    });
  await p.addInitScript((v) => {
    localStorage.setItem("den-agents-by", v);
  }, by);
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForFunction(() =>
    document.body.textContent!.includes("north-agent"),
  );
  return p;
}

const skip = () => !browser && process.env.DEN_SKIP_BROWSER_TESTS === "1";

const headings = (p: Page) =>
  p.$$eval("#agl [data-sort-list^='project:']", (gs) =>
    gs.map((g) => ({
      ws: (g as HTMLElement).dataset.ws,
      count: g.querySelector("[data-count]")?.textContent,
      rows: g.querySelectorAll("[data-agent]").length,
      none: g.querySelectorAll("[data-none]").length,
    })),
  );

describe("issue 2888: the Project view keeps a project that has no running agents", () => {
  for (const width of [1280, 390])
    for (const running of [true, false])
      it(`at ${width}px, ${running ? "one project with a running agent, one empty" : "one project with only stopped agents, one empty"}: both have their heading`, async () => {
        if (skip()) return;
        const p = await open(width, running);
        try {
          const g = await headings(p);
          const byWs = Object.fromEntries(g.map((x) => [x.ws, x]));
          expect(Object.keys(byWs).sort()).toEqual(["north", "south"]);
          expect(byWs.south).toMatchObject({ count: "0", rows: 0, none: 1 });
          expect(byWs.north!.none).toBe(0);
          expect(byWs.north!.count).toBe(running ? "1" : "0");
        } finally {
          await p.context().close();
        }
      });

  for (const width of [1280, 390])
    it(`at ${width}px, a project whose only agent is pinned does not say it has no agents`, async () => {
      if (skip()) return;
      const p = await open(width, true, "project", true);
      try {
        expect(
          await p
            .locator("#agl [data-band='pinned'] [data-agent='north-agent']")
            .count(),
        ).toBe(1);
        const g = Object.fromEntries((await headings(p)).map((x) => [x.ws, x]));
        expect(g.north!.none).toBe(0);
        expect(g.south!.none).toBe(1);
      } finally {
        await p.context().close();
      }
    });

  it("the Need view does not list the empty project", async () => {
    if (skip()) return;
    const p = await open(1280, true, "need");
    try {
      expect(await p.locator("#agl [data-ws='south']").count()).toBe(0);
    } finally {
      await p.context().close();
    }
  });
});
