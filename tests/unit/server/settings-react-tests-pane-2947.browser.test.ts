import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: "agents:\n  max_concurrent: 8\n",
  });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const HOST = "[data-react-pane='tests']";
const SAVE = "[data-dn-foot='save']";
const ROW = "[data-entry='server.gate_cpu']";
const FIELD = `${ROW} input[type='number']`;
const REACT_FIELD = `[data-react-row='server.gate_cpu'] input[type='number']`;

async function open(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, s!.stateDir, s!.base);
  const p = await ctx.newPage();
  await p.goto(`${s!.base}/?settings=tests`);
  await p.waitForSelector(HOST, { state: "attached", timeout: 15_000 });
  return p;
}

const stored = (p: Page) =>
  p.evaluate(async () => {
    const r = await fetch("/api/settings");
    return (await r.json()) as { gate_slots?: { cpuSlots?: number } };
  });

describe("2947: the Tests settings pane is a React pane", () => {
  it("draws its plain rows as React rows", async () => {
    if (!browser) return;
    const p = await open();
    await p.waitForSelector(REACT_FIELD);
    expect(await p.inputValue(FIELD)).toBe("2");
    expect(await p.$$(SAVE)).toHaveLength(1);
    await p.context().close();
  });

  it("an edit marks the row changed; Save stores it through the client", async () => {
    if (!browser) return;
    const p = await open();
    await p.waitForSelector(REACT_FIELD);
    await p.fill(FIELD, "5");
    await p.waitForSelector(`${ROW}[data-dn-changed]`);
    expect((await stored(p)).gate_slots?.cpuSlots).not.toBe(5);
    await p.click(SAVE);
    await p.waitForFunction(
      async () =>
        (
          (await (await fetch("/api/settings")).json()) as {
            gate_slots?: { cpuSlots?: number };
          }
        ).gate_slots?.cpuSlots === 5,
      null,
      { timeout: 15_000 },
    );
    await p.context().close();
  });
});

describe("2947: two React panes in one Settings dialog", () => {
  it("Agents, then Tests, then Agents, then Tests: both panes keep their own React rows, and both stay editable", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    await signIn(ctx, s!.stateDir, s!.base);
    const p = await ctx.newPage();
    await p.goto(`${s!.base}/?settings=agents`);
    const A = "[data-react-row='agents.max_concurrent'] input";
    const T = "[data-react-row='server.gate_cpu'] input[type='number']";
    await p.waitForSelector(A);
    const agentsRows = await p.locator("dialog[open] [data-react-row]").count();
    for (const pane of ["tests", "agents", "tests"]) {
      await p.locator(`dialog[open] a[data-pane="${pane}"]`).click();
      await p.waitForSelector(
        `dialog[open] section[data-pane="${pane}"]:not([hidden])`,
      );
      await p.waitForSelector(pane === "tests" ? T : A);
    }
    await p.locator(`dialog[open] a[data-pane="agents"]`).click();
    await p.waitForSelector(A);
    expect(
      await p
        .locator("dialog[open] section[data-pane='agents'] [data-react-row]")
        .count(),
    ).toBe(agentsRows);
    await p.fill(A, "9");
    await p.waitForSelector(
      "dialog[open] [data-entry='agents.max_concurrent'][data-dn-changed]",
    );
    await p.click(`dialog[open] ${SAVE}`);
    await p.waitForSelector(
      "dialog[open] [data-entry='agents.max_concurrent']:not([data-dn-changed])",
    );
    await p.locator(`dialog[open] a[data-pane="tests"]`).click();
    await p.waitForSelector(T);
    await p.fill(T, String(Number(await p.inputValue(T)) + 1));
    await p.waitForSelector(
      "dialog[open] [data-entry='server.gate_cpu'][data-dn-changed]",
    );
    await ctx.close();
  });
});
