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
