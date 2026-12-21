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
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser && process.env.DEN_SKIP_BROWSER_TESTS === "1";

async function open(address: string) {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const p = await ctx.newPage();
  const saved: (string | null)[] = [];
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.route("**/api/workspaces/*/standing", async (r) => {
    if (r.request().method() === "PUT")
      saved.push((r.request().postDataJSON() as { agent: string }).agent);
    await r.fulfill({
      json: {
        poc: saved.at(-1) ?? "lead",
        agents: [
          { id: "lead", name: "Shop Lead", session: 1 },
          { id: "rev", name: "Shop Reviewer", session: 1 },
        ],
      },
    });
  });
  await signInPage(p, s!.stateDir, s!.base, address);
  await p.waitForSelector("#ws-poc [data-poc-pick]", { state: "attached" });
  return { p, saved };
}

const card = (p: Page) =>
  p.evaluate(() => {
    const host = document.getElementById("ws-poc")!;
    const panel = host.querySelector<HTMLElement>('[data-panel="change"]')!;
    const pick = host.querySelector<HTMLSelectElement>("[data-poc-pick]")!;
    return {
      open: !panel.hidden,
      expanded: host
        .querySelector('[data-act="poc-change"]')!
        .getAttribute("aria-expanded"),
      focused: document.activeElement === pick,
      value: pick.value,
    };
  });

const closed = { open: false, expanded: "false", focused: false };

async function redraw(p: Page) {
  await p.evaluate(async () => {
    const old = document.getElementById("ws-poc");
    await (
      window as unknown as { selectWorkspace(n: string): Promise<void> }
    ).selectWorkspace("north");
    if (old?.isConnected) throw new Error("not_redrawn");
  });
  await p.waitForSelector("#ws-poc [data-poc-pick]", { state: "attached" });
}

describe("issue 3117: a link straight to the point of contact picker", () => {
  it("opens the picker with the focus in it, and saves nothing", async () => {
    if (skip()) return;
    const { p, saved } = await open("/local-dev?project=north&edit=poc");
    try {
      await p.waitForSelector('#ws-poc [data-panel="change"]');
      expect(await card(p)).toEqual({
        open: true,
        expanded: "true",
        focused: true,
        value: "lead",
      });
      expect(saved).toEqual([]);
    } finally {
      await p.context().close();
    }
  });

  it("closed by hand, a redraw of the page doesn't open it again", async () => {
    if (skip()) return;
    const { p } = await open("/local-dev?project=north&edit=poc");
    try {
      await p.waitForSelector('#ws-poc [data-panel="change"]');
      await p.click('#ws-poc [data-act="poc-change"]');
      await redraw(p);
      expect(await card(p)).toMatchObject(closed);
    } finally {
      await p.context().close();
    }
  });

  it("after a save the card is drawn closed", async () => {
    if (skip()) return;
    const { p, saved } = await open("/local-dev?project=north&edit=poc");
    try {
      await p.waitForSelector('#ws-poc [data-panel="change"]');
      await p.selectOption("#ws-poc [data-poc-pick]", "rev");
      await p.waitForSelector('#ws-poc [data-poc="rev"]');
      expect(await card(p)).toMatchObject(closed);
      expect(saved).toEqual(["rev"]);
    } finally {
      await p.context().close();
    }
  });

  for (const address of [
    "/local-dev?project=north&edit=nope",
    "/local-dev?project=north",
    "/local-dev?edit=poc",
    "/local-dev?project=gone&edit=poc",
  ])
    it(`${address} leaves the picker closed`, async () => {
      if (skip()) return;
      const { p, saved } = await open(address);
      try {
        expect(await card(p)).toMatchObject(closed);
        expect(saved).toEqual([]);
      } finally {
        await p.context().close();
      }
    });
});
