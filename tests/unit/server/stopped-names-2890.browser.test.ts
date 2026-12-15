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
const TAGGED = "example-agent-16";
const OTHER = "south-agent";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  for (const [i, id] of [LONG, "short-agent", TAGGED, OTHER].entries())
    s.seed({
      id,
      persona: "planner",
      workspace: id === OTHER ? "south" : "north",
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

const measure = (p: Page, name: string) =>
  p.evaluate((name) => {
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
    const n = nm.getBoundingClientRect();
    const overlap = acts.some((a) => {
      const r = a.getBoundingClientRect();
      return (
        r.width > 0 &&
        r.left < n.right - 1 &&
        r.right > n.left + 1 &&
        r.top < n.bottom - 1 &&
        r.bottom > n.top + 1
      );
    });
    const chip = nm.nextElementSibling as HTMLElement | null;
    const chipBox = chip?.getBoundingClientRect();
    const chipOverName =
      !!chipBox &&
      chipBox.width > 0 &&
      chipBox.left < n.right - 1 &&
      chipBox.right > n.left + 1;
    const when = Array.from(row.querySelectorAll("[data-when]")).filter(
      (e) => e.getClientRects().length > 0,
    ) as HTMLElement[];
    const rowBox = row.getBoundingClientRect();
    const agr = row.querySelector("button[data-id]") as HTMLElement;
    const bar = getComputedStyle(row, "::before");
    const lastBottom = Math.max(
      ...Array.from(row.querySelectorAll("button")).map(
        (b) => b.getBoundingClientRect().bottom,
      ),
    );
    return {
      cut: nm.scrollWidth > nm.clientWidth + 1,
      text: nm.textContent,
      actsInside: acts.map(inside),
      overlap,
      chipOverName,
      sideways: list.scrollWidth > list.clientWidth + 1,
      whenShown: when.length,
      whenWithButtons:
        when.length === 1 &&
        acts.some(
          (a) =>
            Math.abs(
              a.getBoundingClientRect().top -
                when[0]!.getBoundingClientRect().top,
            ) < 20,
        ),
      barWidth: bar.width,
      barColour: bar.backgroundColor,
      barHeight: Math.round(parseFloat(bar.height)),
      rowHeight: Math.round(rowBox.height),
      agrBar: getComputedStyle(agr).borderLeftColor,
      barCoversButtons: rowBox.bottom >= lastBottom - 1,
    };
  }, name);

describe("issue 2890: a stopped agent's name is never cut", () => {
  for (const scheme of ["light", "dark"] as const)
    for (const width of [1280, 390])
      for (const name of [LONG, TAGGED, OTHER])
        it(`${scheme} at ${width}px, ${name}: the whole name shows; the buttons stay in the list; one bar covers the row`, async () => {
          if (skip()) return;
          const p = await open(width, scheme);
          try {
            const m = await measure(p, name);
            expect(m.cut).toBe(false);
            expect(m.text).toContain(name);
            expect(m.actsInside.length).toBeGreaterThan(0);
            expect(m.actsInside.every(Boolean)).toBe(true);
            expect(m.overlap).toBe(false);
            expect(m.chipOverName).toBe(false);
            expect(m.sideways).toBe(false);
            expect(m.barWidth).toBe("4px");
            expect(m.barColour).not.toBe("rgba(0, 0, 0, 0)");
            expect(m.agrBar).toBe("rgba(0, 0, 0, 0)");
            expect(m.barHeight).toBe(m.rowHeight);
            expect(m.barCoversButtons).toBe(true);
          } finally {
            await p.context().close();
          }
        });

  for (const name of [LONG, TAGGED])
    it(`at 1280px, ${name}: the date shows beside the buttons; at 390px it does not`, async () => {
      if (skip()) return;
      const wide = await open(1280, "light");
      try {
        const m = await measure(wide, name);
        expect(m.whenShown).toBe(1);
        expect(m.whenWithButtons).toBe(true);
      } finally {
        await wide.context().close();
      }
      const narrow = await open(390, "light");
      try {
        expect((await measure(narrow, name)).whenShown).toBe(0);
      } finally {
        await narrow.context().close();
      }
    });
});
