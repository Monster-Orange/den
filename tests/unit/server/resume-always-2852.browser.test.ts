import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { enCatalog } from "./helpers/en-catalog.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const READY = { due: "compactions", ready: true, onDue: "ask", compactions: 3 };

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  for (const [i, id] of ["rotated-agent", "plain-agent"].entries())
    s.seed({
      id,
      persona: "planner",
      workspace: "north",
      startedAt: `2026-11-13T09:0${i}:00.000Z`,
      stoppedAt: `2026-11-13T09:0${i}:30.000Z`,
    });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(width: number): Promise<Page> {
  const ctx = await browser!.newContext({ viewport: { width, height: 800 } });
  const p = await ctx.newPage();
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.route("**/api/sessions*", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    for (const row of body.sessions ?? [])
      if (row.agent === "rotated-agent")
        Object.assign(row, { resumable: true, rotation: READY });
      else if (row.agent === "plain-agent") row.resumable = true;
    await r.fulfill({ response: res, json: body });
  });
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForFunction(() =>
    document.body.textContent!.includes("plain-agent"),
  );
  return p;
}

const row = (p: Page, id: string) =>
  p.locator(`#agl [data-agent="${id}"][data-ws]`);
const acts = (p: Page, id: string) =>
  row(p, id)
    .locator("[data-act]")
    .evaluateAll((bs) =>
      bs
        .map((b) => (b as HTMLElement).dataset.act!)
        .filter((a) => ["resume", "fresh", "relaunch", "row-more"].includes(a)),
    );
const skip = () => !browser && process.env.DEN_SKIP_BROWSER_TESTS === "1";

describe("issue 2852: a rotation that is ready never hides Resume", () => {
  for (const width of [1280, 390]) {
    it(`at ${width}px the row offers Resume, then Start fresh from handoff`, async () => {
      if (skip()) return;
      const p = await open(width);
      try {
        expect(await acts(p, "rotated-agent")).toEqual([
          "resume",
          "relaunch",
          "row-more",
        ]);
        expect(await acts(p, "plain-agent")).toEqual(["resume", "row-more"]);
        expect(
          await row(p, "rotated-agent")
            .locator('[data-act="relaunch"]')
            .textContent(),
        ).toBe(enCatalog()["ag.freshHandoff"]);
      } finally {
        await p.context().close();
      }
    });
  }

  it("its menu and details panel keep Resume and add the handoff start", async () => {
    if (skip()) return;
    const p = await open(1280);
    try {
      await row(p, "rotated-agent").locator('[data-act="row-more"]').click();
      const menu = p.getByRole("menu");
      await menu.waitFor();
      const items = await menu
        .getByRole("menuitem")
        .evaluateAll((xs) => xs.map((x) => (x.textContent ?? "").trim()));
      expect(items).toContain(enCatalog()["ag.freshHandoff"]);
      await p.keyboard.press("Escape");
      await row(p, "rotated-agent").locator("[data-details]").click();
      const panel = p.getByRole("dialog");
      await panel.waitFor();
      const keys = await panel
        .locator("[data-agd]")
        .evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.agd));
      expect(keys.slice(0, 3)).toEqual(["close", "resume", "relaunch"]);
    } finally {
      await p.context().close();
    }
  });

  it("its pane bar keeps Resume and adds the handoff start", async () => {
    if (skip()) return;
    const p = await open(1280);
    try {
      const id = await p.evaluate(async () => {
        const res = await fetch("/api/sessions");
        const body = await res.json();
        return (body.sessions as { agent: string; id: string }[])
          .filter((r) => r.agent === "rotated-agent")
          .map((r) => r.id)
          .join("");
      });
      await p.goto(
        `${s!.base}/agents?open=${encodeURIComponent(id)}&layout=tabs`,
      );
      await p.waitForFunction(
        () => document.querySelector('[data-act="relaunch"]') !== null,
        null,
        { timeout: 15_000 },
      );
      const keys = await p
        .locator('[data-act="resume"], [data-act="relaunch"]')
        .evaluateAll((bs) =>
          bs
            .filter((b) => !b.closest("#agl"))
            .map((b) => (b as HTMLElement).dataset.act),
        );
      expect(keys.filter((k) => k === "resume" || k === "relaunch")).toEqual([
        "resume",
        "relaunch",
      ]);
    } finally {
      await p.context().close();
    }
  });
});
