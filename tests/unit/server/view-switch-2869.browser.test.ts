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
  for (const [i, id] of [
    "lead-agent",
    "worker-agent",
    "row-c",
    "row-d",
    "row-e",
    "row-f",
    "row-g",
    "row-h",
  ].entries())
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

type Scheme = "light" | "dark";

async function open(
  width: number,
  o: {
    scheme?: Scheme;
    groups?: boolean;
    language?: string;
    saved?: string;
  } = {},
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    colorScheme: o.scheme ?? "light",
  });
  const p = await ctx.newPage();
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.route("**/api/sessions*", async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    for (const row of body.sessions ?? [])
      if (row.agent === "worker-agent")
        Object.assign(row, { state: "interrupted", resumable: true });
    await r.fulfill({ response: res, json: body });
  });
  if (o.groups)
    await p.route("**/api/hub/groups*", (r) =>
      r.fulfill({
        json: {
          ok: true,
          state: "ok",
          rule: "",
          groups: [],
          hub: "https://hub.example.test/acme",
          groupsUrl: "https://hub.example.test/acme/groups",
        },
      }),
    );
  await p.addInitScript((by) => {
    localStorage.setItem("den-agents-by", by);
  }, o.saved ?? "need");
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  if (o.language) {
    await p.evaluate(
      (language) =>
        (
          window as unknown as {
            denShell: {
              api: (m: string, u: string, b: unknown) => Promise<unknown>;
            };
          }
        ).denShell.api("POST", "/api/settings", { language }),
      o.language,
    );
    await p.reload();
  }
  await p.waitForSelector("[data-by-switch]");
  await p.waitForFunction(() =>
    document.body.textContent!.includes("worker-agent"),
  );
  return p;
}

const skip = () => !browser && process.env.DEN_SKIP_BROWSER_TESTS === "1";

const MEASURE = (sel: string) => {
  const root = document.querySelector(sel) as HTMLElement;
  const probe = (
    prop: "background-color" | "color" | "border-color",
    v: string,
  ) => {
    const el = document.createElement("i");
    el.style.cssText = `${prop}:var(${v})`;
    document.body.append(el);
    const out = getComputedStyle(el).getPropertyValue(prop);
    el.remove();
    return out;
  };
  const bs = Array.from(root.querySelectorAll("button")) as HTMLElement[];
  const rect = (e: Element) => e.getBoundingClientRect();
  const row = root.matches('[role="group"]')
    ? root
    : (root.querySelector('[role="group"]') ?? root);
  const on = bs.find((b) => b.getAttribute("aria-pressed") === "true")!;
  const off = bs.find((b) => b.getAttribute("aria-pressed") !== "true")!;
  const rs = getComputedStyle(row);
  return {
    heights: bs.map((b) => Math.round(rect(b).height)),
    widths: bs.map((b) => Math.round(rect(b).width * 10) / 10),
    tops: bs.map((b) => Math.round(rect(b).top)),
    fonts: bs.map((b) => getComputedStyle(b).fontSize),
    radius: rs.borderTopLeftRadius,
    borderColor: rs.borderTopColor,
    strongBorder: probe("border-color", "--border-strong"),
    divider: getComputedStyle(bs[1]!).borderInlineStartWidth,
    onBg: getComputedStyle(on).backgroundColor,
    onColor: getComputedStyle(on).color,
    accentFill: probe("background-color", "--accent-fill"),
    onAccent: probe("color", "--on-accent"),
    offColor: getComputedStyle(off).color,
    text: probe("color", "--text"),
    fits: row.scrollWidth <= row.clientWidth + 1,
    inside: rect(row).right <= window.innerWidth,
  };
};

async function measure(p: Page, sel: string) {
  await p.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished)),
  );
  return p.evaluate(MEASURE, sel);
}

describe("issue 2869: the view switch matches its approved mock", () => {
  for (const scheme of ["light", "dark"] as const)
    for (const width of [1280, 390])
      it(`${scheme} at ${width}px: size, text, border, dividers, corners and the chosen colour`, async () => {
        if (skip()) return;
        const p = await open(width, { scheme, groups: true });
        try {
          const m = await measure(p, "[data-by-switch]");
          expect(m.heights).toEqual(Array(4).fill(width === 1280 ? 36 : 44));
          for (const w of m.widths) expect(w).toBeGreaterThanOrEqual(72);
          expect(m.fonts).toEqual(Array(4).fill("13px"));
          expect(m.radius).toBe("6px");
          expect(m.borderColor).toBe(m.strongBorder);
          expect(m.divider).toBe("1px");
          expect(m.onBg).toBe(m.accentFill);
          expect(m.onColor).toBe(m.onAccent);
          expect(m.offColor).toBe(m.text);
        } finally {
          await p.context().close();
        }
      });

  for (const language of ["en", "es", "ja"])
    it(`four choices stay on one line at 390px in ${language}`, async () => {
      if (skip()) return;
      const p = await open(390, { groups: true, language });
      try {
        const m = await measure(p, "[data-by-switch]");
        expect(m.widths).toHaveLength(4);
        expect(new Set(m.tops).size).toBe(1);
        expect({ w: m.widths, fits: m.fits, inside: m.inside }).toEqual({
          w: m.widths,
          fits: true,
          inside: true,
        });
      } finally {
        await p.evaluate(() =>
          (
            window as unknown as {
              denShell: {
                api: (m: string, u: string, b: unknown) => Promise<unknown>;
              };
            }
          ).denShell.api("POST", "/api/settings", { language: "en" }),
        );
        await p.context().close();
      }
    });

  it("the switch sits below the notice box, inside the list, above the sections", async () => {
    if (skip()) return;
    const p = await open(1280, {});
    try {
      const order = await p.evaluate(() => {
        const list = document.querySelector("#agl")!;
        const note = list.querySelector('[data-note="interrupted"]');
        const sw = list.querySelector("[data-by-switch]");
        const section = list.querySelector("[data-band], [data-stopped]");
        const before = (a: Element | null, b: Element | null) =>
          !!a &&
          !!b &&
          !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        return {
          inList: !!sw,
          noteFirst: before(note, sw ?? null),
          sectionAfter: before(sw ?? null, section),
        };
      });
      expect(order).toEqual({
        inList: true,
        noteFirst: true,
        sectionAfter: true,
      });
    } finally {
      await p.context().close();
    }
  });

  it("a repaint with the switch focused keeps where the list was scrolled", async () => {
    if (skip()) return;
    const p = await open(1280, {});
    try {
      await p.setViewportSize({ width: 1280, height: 330 });
      await p.focus('[data-by-switch] [data-by="need"]');
      const before = await p.evaluate(() => {
        const l = document.getElementById("agl")!;
        l.scrollTop = l.scrollHeight;
        return l.scrollTop;
      });
      expect(before).toBeGreaterThan(0);
      await p.keyboard.press("Control+Shift+2");
      await p.waitForFunction(
        () => new URL(location.href).searchParams.get("layout") === "tabs",
      );
      const after = await p.evaluate(
        () => document.getElementById("agl")!.scrollTop,
      );
      expect(after).toBe(before);
    } finally {
      await p.context().close();
    }
  });

  it("an agent moved with Alt+arrow in My order stays in view as the list is redrawn", async () => {
    if (skip()) return;
    const p = await open(1280, { saved: "mine" });
    try {
      await p.setViewportSize({ width: 1280, height: 330 });
      const rows = p.locator("#agl button[data-id]");
      const id = await p.evaluate(() =>
        document.querySelector("#agl button[data-id]")!.getAttribute("data-id"),
      );
      await p.locator(`#agl button[data-id="${id}"]`).focus();
      for (let i = 1; i <= 6; i++) {
        await p.keyboard.press("Alt+ArrowDown");
        await p.waitForFunction(
          ([want, at]) =>
            Array.from(
              document.querySelectorAll("#agl button[data-id]"),
            ).findIndex((b) => b.getAttribute("data-id") === want) >= at &&
            (document.activeElement as HTMLElement | null)?.dataset.id === want,
          [id, i] as [string | null, number],
          { timeout: 10_000 },
        );
      }
      await p.waitForFunction(
        (want) => {
          const at = document.activeElement as HTMLElement | null;
          const list = document.getElementById("agl")!;
          if (at?.dataset.id !== want) return false;
          const r = at.getBoundingClientRect();
          const l = list.getBoundingClientRect();
          return r.top >= l.top - 1 && r.bottom <= l.bottom + 1;
        },
        id,
        { timeout: 10_000 },
      );
      const index = await rows.evaluateAll(
        (bs, want) => bs.findIndex((b) => b.getAttribute("data-id") === want),
        id,
      );
      expect(index).toBeGreaterThan(2);
    } finally {
      await p.context().close();
    }
  });

  it("choosing a view still works with the mouse and keeps the choice pressed", async () => {
    if (skip()) return;
    const p = await open(1280, {});
    try {
      await p.click('[data-by-switch] [data-by="project"]');
      expect(
        await p.getAttribute(
          '[data-by-switch] [data-by="project"]',
          "aria-pressed",
        ),
      ).toBe("true");
      expect(
        await p.getAttribute(
          '[data-by-switch] [data-by="need"]',
          "aria-pressed",
        ),
      ).toBe("false");
    } finally {
      await p.context().close();
    }
  });
});

describe("issue 2869: Focus, Tabs and Tile match the same style", () => {
  for (const scheme of ["light", "dark"] as const)
    it(`${scheme} at 1280px: three equal 72 x 36 buttons in the switch style`, async () => {
      if (skip()) return;
      const p = await open(1280, { scheme });
      try {
        const m = await measure(p, "[data-layouts]");
        expect(m.heights).toEqual([36, 36, 36]);
        expect(m.widths).toEqual([72, 72, 72]);
        expect(m.fonts).toEqual(["13px", "13px", "13px"]);
        expect(m.radius).toBe("6px");
        expect(m.borderColor).toBe(m.strongBorder);
        expect(m.divider).toBe("1px");
        expect(m.onBg).toBe(m.accentFill);
        expect(m.onColor).toBe(m.onAccent);
        expect(m.offColor).toBe(m.text);
      } finally {
        await p.context().close();
      }
    });

  it("at 390px it stays hidden, as designed", async () => {
    if (skip()) return;
    const p = await open(390, {});
    try {
      expect(await p.locator("[data-layouts]").isVisible()).toBe(false);
    } finally {
      await p.context().close();
    }
  });

  it("choosing a layout still works", async () => {
    if (skip()) return;
    const p = await open(1280, {});
    try {
      await p.click('[data-layouts] [data-layout="tabs"]');
      expect(
        await p.getAttribute(
          '[data-layouts] [data-layout="tabs"]',
          "aria-pressed",
        ),
      ).toBe("true");
    } finally {
      await p.context().close();
    }
  });
});
