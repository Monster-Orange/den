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
const LONG = "example-worker-1143-carry-my-doc";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  for (const [i, id] of [LONG, "short-agent"].entries())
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

async function open(width: number, scheme: "light" | "dark"): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    colorScheme: scheme,
  });
  const p = await ctx.newPage();
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.addInitScript(() => {
    localStorage.setItem("den-agents-by", "need");
    localStorage.setItem("den-agents-stopped-open", "1");
  });
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForFunction(
    (name) => document.body.textContent!.includes(name),
    LONG,
  );
  return p;
}

const skip = () => !browser && process.env.DEN_SKIP_BROWSER_TESTS === "1";

describe("issue 2890: a stopped agent's name is never cut", () => {
  for (const scheme of ["light", "dark"] as const)
    for (const width of [1280, 390])
      it(`${scheme} at ${width}px: the whole name shows; the buttons stay in the list`, async () => {
        if (skip()) return;
        const p = await open(width, scheme);
        try {
          const m = await p.evaluate((name) => {
            const row = document.querySelector(
              `#agl [data-agent="${name}"]`,
            ) as HTMLElement;
            const nm = row.querySelector("[data-name]") as HTMLElement;
            const list = document.getElementById("agl")!;
            const l = list.getBoundingClientRect();
            const acts = Array.from(
              row.querySelectorAll("[data-act]"),
            ) as HTMLElement[];
            const inside = (e: Element) => {
              const r = e.getBoundingClientRect();
              return r.left >= l.left - 1 && r.right <= l.right + 1;
            };
            return {
              cut: nm.scrollWidth > nm.clientWidth + 1,
              text: nm.textContent,
              actsInside: acts.map(inside),
              actsShown: acts.map((a) => a.getClientRects().length > 0),
              sideways: list.scrollWidth > list.clientWidth + 1,
            };
          }, LONG);
          expect(m.cut).toBe(false);
          expect(m.text).toContain(LONG);
          expect(m.actsInside.length).toBeGreaterThan(0);
          expect(m.actsInside.every(Boolean)).toBe(true);
          expect(m.sideways).toBe(false);
        } finally {
          await p.context().close();
        }
      });
});
