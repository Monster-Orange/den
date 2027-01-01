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
const SHORT = "sam";
const VLONG = "example-worker-1143-carry-my-documents-to-the-new-one";
const INT = "example-interrupted-worker-with-a-long-name";
const RDY = "example-ready-worker-with-a-long-name-here";
const PIN = "example-pinned-worker-with-a-long-name";
const NAMES = [LONG, TAGGED, SHORT, VLONG, INT, RDY];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  for (const [i, id] of [...NAMES, PIN].entries())
    s.seed({
      id,
      persona: "planner",
      workspace: id === VLONG || id === RDY ? "south" : "north",
      startedAt: `2026-11-13T09:0${i}:00.000Z`,
      stoppedAt: `2026-11-13T09:0${i}:30.000Z`,
    });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const SAME_YEAR = new Date("2026-11-20T10:00:00.000Z");
const NEXT_YEAR = new Date("2027-01-02T10:00:00.000Z");

async function open(
  width: number,
  scheme: "light" | "dark",
  now = SAME_YEAR,
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    colorScheme: scheme,
  });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(now);
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.route("**/api/sessions*", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    for (const row of body.sessions ?? []) {
      if (row.agent === INT) row.state = "interrupted";
      if (row.agent === PIN)
        Object.assign(row, {
          state: "running",
          stoppedAt: null,
          pinned: true,
          pin: 1,
        });
      if (row.agent === RDY)
        row.rotation = { due: "context", ready: true, onDue: "on" };
    }
    await r.fulfill({ response: res, json: body });
  });
  await p.addInitScript(() => {
    localStorage.setItem("den-agents-by", "need");
    localStorage.setItem("den-agents-stopped-open", "1");
  });
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForFunction(
    (name) => document.body.textContent!.includes(name),
    VLONG,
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
    const range = document.createRange();
    range.selectNodeContents(nm);
    const lines = Array.from(range.getClientRects());
    const textRight = Math.max(...lines.map((r) => r.right));
    const nameBox = nm.getBoundingClientRect();
    const acts = Array.from(
      row.querySelectorAll("button[data-act]"),
    ) as HTMLElement[];
    const chip = row.querySelector("[data-chip]") as HTMLElement;
    const hit = (a: DOMRect, b: DOMRect) =>
      a.width > 0 &&
      b.width > 0 &&
      a.left < b.right - 1 &&
      a.right > b.left + 1 &&
      a.top < b.bottom - 1 &&
      a.bottom > b.top + 1;
    const markBoxes = [chip, ...acts].map((e) => e.getBoundingClientRect());
    const when = Array.from(row.querySelectorAll("[data-when]")).filter(
      (e) => e.getClientRects().length > 0,
    ) as HTMLElement[];
    const rowBox = row.getBoundingClientRect();
    const lastBottom = Math.max(
      ...Array.from(row.querySelectorAll("button")).map(
        (b) => b.getBoundingClientRect().bottom,
      ),
    );
    const bar = getComputedStyle(row, "::before");
    const first = acts[0]!.getBoundingClientRect();
    return {
      textRight: textRight - l.right,
      textLeft: l.left - Math.min(...lines.map((r) => r.left)),
      text: nm.textContent,
      actsInside: acts.every((a) => {
        const r = a.getBoundingClientRect();
        return r.left >= l.left - 1 && r.right <= l.right + 1;
      }),
      overName: markBoxes.some((b) => hit(b, nameBox)),
      chipShown: chip.getBoundingClientRect().width > 0,
      chipText: chip.textContent,
      sideways: list.scrollWidth > list.clientWidth + 1,
      whenShown: when.length,
      whenText: when.map((e) => e.textContent).join(" "),
      whenBeside:
        when.length === 1 &&
        Math.abs(when[0]!.getBoundingClientRect().top - first.top - 3) < 20,
      oneLine:
        first.top + first.height / 2 > nameBox.top &&
        first.top + first.height / 2 < nameBox.bottom,
      below: first.top >= nameBox.bottom - 1,
      actsRight: Math.round(
        Math.max(...acts.map((a) => a.getBoundingClientRect().right)),
      ),
      barWidth: bar.width,
      barColour: bar.backgroundColor,
      barHeight: Math.round(parseFloat(bar.height)),
      rowHeight: Math.round(rowBox.height),
      barCoversButtons: rowBox.bottom >= lastBottom - 1,
    };
  }, name);

describe("issue 2890: a stopped agent's name is never cut", () => {
  for (const [scheme, width, now] of (["light", "dark"] as const).flatMap(
    (scheme) =>
      [1280, 390, 320].flatMap((width) =>
        [SAME_YEAR, NEXT_YEAR].map((now) => [scheme, width, now] as const),
      ),
  ))
    it(`${scheme} at ${width}px in ${now.getUTCFullYear()}: each name and mark shows inside the list; one bar covers each row`, async () => {
      if (skip()) return;
      const p = await open(width, scheme, now);
      try {
        for (const name of NAMES) {
          const m = await measure(p, name);
          expect(m.text).toContain(name);
          expect({ name, over: m.textRight > 1 }).toEqual({
            name,
            over: false,
          });
          expect(m.textLeft).toBeLessThanOrEqual(1);
          expect(m.actsInside).toBe(true);
          expect(m.overName).toBe(false);
          expect(m.chipShown).toBe(true);
          expect(m.sideways).toBe(false);
          expect(m.barWidth).toBe("4px");
          expect(m.barColour).not.toBe("rgba(0, 0, 0, 0)");
          expect(m.barHeight).toBe(m.rowHeight);
          expect(m.barCoversButtons).toBe(true);
        }
      } finally {
        await p.context().close();
      }
    });

  it("at 1280px a short tagged name stays on one line; long names take two; the buttons end at the same edge", async () => {
    if (skip()) return;
    const p = await open(1280, "light");
    try {
      const one = await measure(p, SHORT);
      expect(one.oneLine).toBe(true);
      const edges = new Set([one.actsRight]);
      for (const name of [LONG, VLONG, INT, RDY]) {
        const m = await measure(p, name);
        expect(m.below).toBe(true);
        edges.add(m.actsRight);
      }
      expect([...edges].length).toBe(1);
    } finally {
      await p.context().close();
    }
  });

  it("a date from last year shows its year; the name stays whole and the buttons end at the same edge", async () => {
    if (skip()) return;
    const p = await open(1280, "light", NEXT_YEAR);
    try {
      const edges = new Set<number>();
      for (const name of [SHORT, LONG, VLONG, INT, RDY]) {
        const m = await measure(p, name);
        expect(m.text).toContain(name);
        expect(m.whenShown).toBe(1);
        expect(m.whenText).toContain("2026");
        expect(m.overName).toBe(false);
        edges.add(m.actsRight);
      }
      expect([...edges].length).toBe(1);
    } finally {
      await p.context().close();
    }
  });

  it("the marks for an interrupted and a ready agent keep their words", async () => {
    if (skip()) return;
    const p = await open(390, "light");
    try {
      const a = await measure(p, INT);
      const b = await measure(p, RDY);
      expect(a.chipText!.trim().length).toBeGreaterThan(0);
      expect(b.chipText!.trim().length).toBeGreaterThan(0);
      expect(a.chipText).not.toBe(b.chipText);
    } finally {
      await p.context().close();
    }
  });

  it("the date shows at 1280px and not at 390px", async () => {
    if (skip()) return;
    const wide = await open(1280, "light");
    try {
      for (const name of [SHORT, LONG]) {
        const m = await measure(wide, name);
        expect(m.whenShown).toBe(1);
      }
    } finally {
      await wide.context().close();
    }
    const narrow = await open(390, "light");
    try {
      expect((await measure(narrow, LONG)).whenShown).toBe(0);
    } finally {
      await narrow.context().close();
    }
  });

  for (const scheme of ["light", "dark"] as const)
    for (const width of [1280, 390])
      it(`${scheme} at ${width}px a pinned agent's name is whole`, async () => {
        if (skip()) return;
        const p = await open(width, scheme);
        try {
          const m = await p.evaluate((name) => {
            const row = document.querySelector(
              `#agl [data-band="pinned"] [data-agent="${name}"]`,
            ) as HTMLElement;
            const nm = row.querySelector("[data-name]") as HTMLElement;
            const l = document.getElementById("agl")!.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(nm);
            const lines = Array.from(range.getClientRects());
            return {
              cut: nm.scrollWidth - nm.clientWidth,
              right: Math.max(...lines.map((r) => r.right)) - l.right,
              text: nm.textContent,
            };
          }, PIN);
          expect(m.text).toContain(PIN);
          expect(m.cut).toBeLessThanOrEqual(1);
          expect(m.right).toBeLessThanOrEqual(1);
        } finally {
          await p.context().close();
        }
      });

  for (const width of [1280, 390])
    it(`at ${width}px a click on a stopped agent's mark opens its details, with no second tab stop`, async () => {
      if (skip()) return;
      const p = await open(width, "light");
      try {
        const mark = p.locator(`#agl [data-agent="${LONG}"] [data-chip]`);
        expect(
          await mark.evaluate(
            (e) => (e as HTMLElement).tabIndex < 0 && e.tagName !== "BUTTON",
          ),
        ).toBe(true);
        await mark.click();
        await p.getByRole("dialog").waitFor({ timeout: 5000 });
        expect(await p.getByRole("dialog").count()).toBe(1);
      } finally {
        await p.context().close();
      }
    });

  for (const width of [1280, 390])
    it(`at ${width}px the buttons beside the mark do only their own job`, async () => {
      if (skip()) return;
      const p = await open(width, "light");
      try {
        await p
          .locator(`#agl [data-agent="${LONG}"] [data-act="row-more"]`)
          .click();
        await p.getByRole("menu").waitFor({ timeout: 5000 });
        expect(await p.getByRole("dialog").count()).toBe(0);
      } finally {
        await p.context().close();
      }
    });
});
