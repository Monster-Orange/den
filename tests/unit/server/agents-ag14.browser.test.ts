import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { readRecord } from "../../../src/shared/agents/records.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { loadPty } from "../../../src/sessions/pty.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
let latest = "";
const PTY = loadPty().available;
const errors: string[] = [];
const TOKEN = {
  scout: "11111111-1111-4111-8111-111111111111",
  night: "22222222-2222-4222-8222-222222222222",
  dawn: "33333333-3333-4333-8333-333333333333",
};
const STOPPED_AT = "2026-11-06T10:00:00.000Z";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ bins: { codex: "codex-cli 0.50.0" } });
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
  s.seed({
    id: "scout",
    persona: "reviewer",
    workspace: "north",
    resumeToken: TOKEN.scout,
    stoppedAt: STOPPED_AT,
  });
  s.seed({
    id: "lookout",
    persona: "devops",
    workspace: "north",
    runtime: "codex",
    stoppedAt: STOPPED_AT,
  });
  s.seed({
    id: "keeper",
    persona: "planner",
    workspace: "north",
    resumeToken: "44444444-4444-4444-8444-444444444444",
    stoppedAt: STOPPED_AT,
  });
  s.seed({
    id: "night",
    persona: "reviewer",
    workspace: "south",
    resumeToken: TOKEN.night,
  });
  s.seed({
    id: "dawn",
    persona: "devops",
    workspace: "south",
    resumeToken: TOKEN.dawn,
  });
}, 60_000);

beforeEach(() => {
  errors.length = 0;
});

afterEach(() => {
  expect(errors).toEqual([]);
});

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

async function open(ws: string, more = ""): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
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
  p.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await signInPage(p, s!.stateDir, s!.base, `/agents?ws=${ws}${more}`);
  await p.waitForSelector("#agl:not([aria-busy]) .agr", {
    state: "attached",
    timeout: 20_000,
  });
  return p;
}

const row = (p: Page, id: string) =>
  p.locator(`#agl .agst[data-agent="${id}"]`);
const acts = (p: Page, id: string) =>
  row(p, id)
    .locator(".agacts [data-act]")
    .evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.act));

const RR = "Resume after a restart";

async function menuOf(p: Page, id: string): Promise<string[]> {
  await row(p, id).locator('[data-act="row-more"]').click();
  const menu = p.locator('.den-pop[role="menu"]');
  await menu.waitFor();
  const items = await menu
    .locator(".den-mi")
    .evaluateAll((xs) => xs.map((x) => (x.textContent ?? "").trim()));
  await p.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" }).catch(() => undefined);
  return items;
}

function withoutSigninIds(log: string): string {
  const said = log.matchAll(
    /signin-request (?:start|end) ([A-Za-z0-9_-]{16,}):/g,
  );
  return [...said].reduce((text, [, id]) => text.split(id!).join(""), log);
}

describe("stopped agents on the Agents page (AG-14, D37)", () => {
  it("are listed one line each: a hollow dot, the name, a chip, when; Resume and ⋯", async () => {
    if (skip()) return;
    const p = await open("north");
    expect(await row(p, "scout").getAttribute("data-state")).toBe("stopped");
    expect(await acts(p, "scout")).toEqual(["resume", "row-more"]);
    expect(await menuOf(p, "scout")).toEqual([
      "Pin to top",
      "Start fresh",
      `${RR}persona's`,
      "Let it end with its pull request",
      "Move to project…",
      "Move up",
      "Move to top",
      "Remove",
    ]);
    expect(
      (await row(p, "scout").locator(".stchip").textContent())?.trim(),
    ).toBe("Stopped");
    expect(
      (await row(p, "scout").locator(".when").textContent())?.trim(),
    ).not.toBe("");
    const tip = (await row(p, "scout").locator(".agr").getAttribute("title"))!;
    expect(tip).toContain("reviewer · scout");
    expect(tip).toMatch(/stopped/i);
    expect(await row(p, "scout").locator(".meta, .why").count()).toBe(0);
    expect(await row(p, "scout").locator('[data-act="rename"]').count()).toBe(
      0,
    );
    expect(
      await row(p, "scout").locator(".den-dot").getAttribute("class"),
    ).toMatch(/\boff\b.*\bhollow\b/);
    expect(
      await row(p, "scout")
        .locator(".den-dot")
        .evaluate((d) => getComputedStyle(d).backgroundColor),
    ).toBe("rgba(0, 0, 0, 0)");
    const btn = await row(p, "scout")
      .locator('[data-act="resume"]')
      .evaluate((b) => {
        const c = getComputedStyle(b);
        return { padding: c.padding, size: c.fontSize };
      });
    expect(btn).toEqual({ padding: "2px 9px", size: "12.5px" });
    expect(
      await row(p, "scout")
        .locator('[data-act="resume"]')
        .getAttribute("class"),
    ).toMatch(/\bprimary\b/);
    const [r1, b1] = await Promise.all([
      row(p, "scout").boundingBox(),
      row(p, "scout").locator('[data-act="resume"]').boundingBox(),
    ]);
    expect(r1!.height).toBeLessThanOrEqual(40);
    expect(b1!.y).toBeGreaterThanOrEqual(r1!.y);
    expect(b1!.y + b1!.height).toBeLessThanOrEqual(r1!.y + r1!.height);
    const group = p.locator("#agl details[data-stopped]");
    expect((await group.locator("summary").textContent())?.trim()).toBe(
      "Stopped (3)",
    );
    expect(await group.getAttribute("open")).not.toBeNull();
    expect(
      await p.locator('#agl [data-act="remove-stopped"]').isVisible(),
    ).toBe(true);
    await p.context().close();
  }, 60_000);

  it("in a narrow list (a pane open beside it), nothing in a stopped row overlaps or spills, in en, es and ja", async () => {
    if (skip()) return;
    for (const lang of ["en", "es", "ja"] as const) {
      if (lang !== "en")
        expect(await s!.settings({ language: lang })).toBe(200);
      try {
        const p = await open("north");
        await row(p, "scout").waitFor();
        for (const w of [300, 260, 360, 520]) {
          await p.evaluate((w) => {
            (document.querySelector("#agl") as HTMLElement).style.width =
              `${w}px`;
          }, w);
          const bad = await p.$$eval("#agl .agst1", (rows) => {
            const out: string[] = [];
            const box = (e: Element | null) => e?.getBoundingClientRect();
            const shown = (b?: DOMRect) => !!b && b.width > 0 && b.height > 0;
            const over = (a: DOMRect, b: DOMRect) =>
              a.left < b.right - 0.5 &&
              b.left < a.right - 0.5 &&
              a.top < b.bottom - 0.5 &&
              b.top < a.bottom - 0.5;
            for (const r of rows) {
              const id = (r as HTMLElement).dataset.agent;
              const parts = [".nm", ".stchip", ".when"]
                .map((sel) => [sel, box(r.querySelector(sel))] as const)
                .filter(([, b]) => shown(b));
              const btns = [...r.querySelectorAll(".agacts .den-btn")].map(
                (b) => b.getBoundingClientRect(),
              );
              const rowBox = (r as HTMLElement).getBoundingClientRect();
              if (btns.length) {
                const right = Math.max(...btns.map((b) => b.right));
                if (rowBox.right - right > 9)
                  out.push(`${id} buttons are not at the row's right edge`);
              }
              for (const [sel, b] of parts) {
                if (b!.right > rowBox.right + 0.5)
                  out.push(`${id} ${sel} spills out of its row`);
                for (const bb of btns)
                  if (over(b!, bb)) out.push(`${id} ${sel} under a button`);
              }
              for (let i = 0; i < parts.length; i++)
                for (let j = i + 1; j < parts.length; j++)
                  if (over(parts[i][1]!, parts[j][1]!))
                    out.push(`${id} ${parts[i][0]} over ${parts[j][0]}`);
              const when = r.querySelector(".when") as HTMLElement | null;
              if (
                when &&
                shown(box(when)) &&
                when.scrollWidth > when.clientWidth + 0.5
              )
                out.push(`${id} .when clipped`);
            }
            return out;
          });
          expect([lang, w, bad]).toEqual([lang, w, []]);
        }
        await p.context().close();
      } finally {
        if (lang !== "en") await s!.settings({ language: null });
      }
    }
  }, 120_000);

  it("D59: Resume after a restart, in ⋯: a check that sets this agent's own, over its persona's", async () => {
    if (skip()) return;
    const p = await open("north");
    const rec = () =>
      JSON.parse(
        fs.readFileSync(
          path.join(s!.stateDir, "agents", "scout.json"),
          "utf-8",
        ),
      ) as Record<string, unknown>;
    const item = () =>
      p.locator('.den-pop[role="menu"] .den-mi', { hasText: RR });
    await row(p, "scout").locator('[data-act="row-more"]').click();
    expect(await item().getAttribute("aria-checked")).toBe("false");
    await item().click();
    for (let i = 0; i < 50 && rec().resumeOnRestart !== true; i++)
      await p.waitForTimeout(100);
    expect(rec().resumeOnRestart).toBe(true);
    await p.waitForFunction(() => !document.querySelector(".den-pop"));
    for (let i = 0; i < 50; i++) {
      await row(p, "scout").locator('[data-act="row-more"]').click();
      await item().waitFor();
      if ((await item().getAttribute("aria-checked")) === "true") break;
      await p.keyboard.press("Escape");
      await p.waitForTimeout(100);
    }
    expect(await item().getAttribute("aria-checked")).toBe("true");
    expect((await item().textContent())?.trim()).toBe(RR);
    await item().click();
    for (let i = 0; i < 50 && rec().resumeOnRestart !== false; i++)
      await p.waitForTimeout(100);
    expect(rec().resumeOnRestart).toBe(false);
    await p.context().close();
  }, 60_000);

  it("a runtime that can't resume offers Start fresh, and says why in its tooltip", async () => {
    if (skip()) return;
    const p = await open("north");
    expect(await acts(p, "lookout")).toEqual(["fresh", "row-more"]);
    expect(await menuOf(p, "lookout")).toEqual([
      "Pin to top",
      `${RR}persona's`,
      "Let it end with its pull request",
      "Move to project…",
      "Move up",
      "Move down",
      "Move to top",
      "Remove",
    ]);
    expect(
      await row(p, "lookout").locator(".agr").getAttribute("title"),
    ).toContain("codex can't resume a conversation");
    await p.context().close();
  }, 60_000);

  it("its pane has the details the row leaves out, and Resume, Start fresh and Remove", async () => {
    if (skip() || !PTY) return;
    const before = s!.made.length;
    const host = await connectHost(sessionPaths(s!.stateDir).socket);
    const info = await host.start({
      name: "acme-north:ender",
      cwd: s!.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    host.close();
    s!.made[before].exit(3);
    s!.seed({
      id: "ender",
      persona: "reviewer",
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: "acme-north:ender",
      resumeToken: "88888888-8888-4888-8888-888888888888",
    });
    const p = await open("north");
    const group = p.locator("#agl details[data-stopped]");
    await group.waitFor();
    if ((await group.getAttribute("open")) === null)
      await group.locator("summary").click();
    await row(p, "ender").waitFor({ timeout: 15_000 });
    expect(
      (await row(p, "ender").locator(".stchip").textContent())?.trim(),
    ).toBe("Exited");
    await row(p, "ender").locator(".agr").click();
    await p.locator('.den-agd [data-agd="open"]').click();
    const bar = p.locator(".pane .bar2", { hasText: "ender" }).first();
    await bar.locator('[data-act="resume"]').waitFor({ timeout: 15_000 });
    expect(await bar.locator(".where").textContent()).toContain(
      "reviewer · ender",
    );
    expect(
      await bar.evaluate((b) =>
        Math.abs(
          b.querySelector(".where")!.getBoundingClientRect().top -
            b.querySelector("b")!.getBoundingClientRect().top,
        ),
      ),
    ).toBeLessThan(4);
    expect(
      await bar.locator(".where .rt").evaluate((e) => {
        const c = getComputedStyle(e);
        return e.getBoundingClientRect().width > 40 && c.textOverflow;
      }),
    ).toBe("ellipsis");
    expect((await bar.locator("[data-why]").textContent())?.trim()).toMatch(
      /exited/i,
    );
    await bar.locator('[data-act="more"]').click();
    const menu = p.locator('.den-pop[role="menu"]');
    await menu.waitFor();
    const items = await menu
      .locator(".den-mi")
      .evaluateAll((xs) => xs.map((x) => (x.textContent ?? "").trim()));
    expect(items).toContain("Start fresh");
    expect(items).toContain("Remove");
    expect(items.some((x) => /^Rename/.test(x))).toBe(false);
    await p.keyboard.press("Escape");
    await row(p, "ender").locator('[data-act="row-more"]').click();
    await p
      .locator('.den-pop[role="menu"] .den-mi', { hasText: "Remove" })
      .click();
    await row(p, "ender").waitFor({ state: "detached" });
    await p.context().close();
  }, 60_000);

  describe("D45: a stopped agent's details, from its row", () => {
    const det = (p: Page) => p.locator('.den-agd[role="dialog"]');
    const btn = (p: Page, id: string) => row(p, id).locator(".agr");
    async function shown(p: Page): Promise<void> {
      const g = p.locator("#agl details[data-stopped]");
      if ((await g.count()) && (await g.getAttribute("open")) === null)
        await g.locator("summary").click();
    }

    it("a click opens them beside the row: who, how it ended, what it was last asked, where; Resume first", async () => {
      if (skip()) return;
      const dir = path.join(s!.tmp, "home", ".claude", "projects", "-seeded");
      fs.mkdirSync(dir, { recursive: true });
      const line = (o: unknown) => `${JSON.stringify(o)}\n`;
      fs.writeFileSync(
        path.join(dir, `${TOKEN.scout}.jsonl`),
        line({
          type: "user",
          timestamp: "2026-11-06T09:30:00.000Z",
          message: { role: "user", content: "Review the north release notes" },
        }) +
          line({
            type: "assistant",
            message: {
              role: "assistant",
              stop_reason: "end_turn",
              content: [],
            },
          }) +
          line({
            type: "user",
            isCompactSummary: true,
            isVisibleInTranscriptOnly: true,
            message: {
              role: "user",
              content: "This session is being continued",
            },
          }),
      );
      const p = await open("north");
      await shown(p);
      await btn(p, "scout").click();
      await det(p).waitFor();
      expect(await btn(p, "scout").getAttribute("aria-expanded")).toBe("true");
      const text = (await det(p).textContent()) ?? "";
      for (const want of ["reviewer", "den-claude", "Stopped", "north"])
        expect(text).toContain(want);
      await det(p)
        .getByText("Review the north release notes")
        .waitFor({ timeout: 10_000 });
      expect(text).not.toContain("This session is being continued");
      const actions = await det(p)
        .locator(".den-svp-acts .den-btn")
        .evaluateAll((bs) =>
          bs.map((b) => [
            (b as HTMLElement).dataset.agd,
            b.classList.contains("primary"),
            b.classList.contains("sm"),
          ]),
        );
      expect(actions.slice(0, 3)).toEqual([
        ["resume", true, true],
        ["fresh", false, true],
        ["remove", false, true],
      ]);
      expect(actions.every((a) => a[2] === true)).toBe(true);
      expect(
        await p.evaluate(
          () => (document.activeElement as HTMLElement)?.dataset?.agd,
        ),
      ).toBe("resume");
      expect(await acts(p, "scout")).toContain("resume");
      await p.context().close();
    }, 60_000);

    it("Esc closes them and focus goes back to the row; a click outside closes them; Enter on the row opens them", async () => {
      if (skip()) return;
      const p = await open("north");
      await shown(p);
      await btn(p, "scout").click();
      await det(p).waitFor();
      await p.keyboard.press("Escape");
      await det(p).waitFor({ state: "detached" });
      expect(
        await p.evaluate(() =>
          (document.activeElement as HTMLElement)
            ?.closest(".agst")
            ?.getAttribute("data-agent"),
        ),
      ).toBe("scout");
      expect(await btn(p, "scout").getAttribute("aria-expanded")).toBe("false");
      await p.keyboard.press("Enter");
      await det(p).waitFor();
      await p.mouse.click(5, 5);
      await det(p).waitFor({ state: "detached" });
      await p.context().close();
    }, 60_000);

    async function openLate(delay: number, inTime = false) {
      const p = await open("north");
      await shown(p);
      await p.route(
        "**/api/workspaces/north/agents/scout/details",
        async (r) => {
          await new Promise((z) => setTimeout(z, delay));
          await r.fulfill({
            json: {
              lastPrompt: {
                text: Array(12)
                  .fill(
                    "Count the notes in every folder and say which are new.",
                  )
                  .join(" "),
                at: "2026-11-06T09:30:00.000Z",
              },
            },
          });
        },
      );
      await p.evaluate(
        ([delay, inTime]) => {
          const w = window as unknown as {
            __rects: string[];
            __tops: number[];
            __placed: number;
          };
          if (inTime) {
            const real = window.setTimeout;
            window.setTimeout = ((
              f: TimerHandler,
              ms?: number,
              ...a: unknown[]
            ) => {
              if (
                !document.querySelector('[role="dialog"][data-state="loading"]')
              )
                return real(f, ms, ...a);
              window.setTimeout = real;
              (window as unknown as { __heldOpen: number }).__heldOpen =
                ms ?? 0;
              return real(() => {}, 2 ** 31 - 1);
            }) as typeof window.setTimeout;
          }
          w.__rects = [];
          w.__tops = [];
          w.__placed = 0;
          const set = CSSStyleDeclaration.prototype.setProperty;
          CSSStyleDeclaration.prototype.setProperty = function (
            this: CSSStyleDeclaration,
            k: string,
            ...rest: [string | null, string?]
          ) {
            const g = document.querySelector(
              '[role="dialog"][data-state]',
            ) as HTMLElement | null;
            if (k === "top" && g && g.style === this) w.__placed++;
            return set.call(this, k, ...rest);
          };
          const w2 = w as unknown as {
            __atReady: { h: number; y: number; report: boolean } | null;
          };
          w2.__atReady = null;
          new MutationObserver(() => {
            const g = document.querySelector(
              '[role="dialog"][data-state]',
            ) as HTMLElement | null;
            if (!g || g.dataset.state !== "ready" || w2.__atReady) return;
            const b = g.getBoundingClientRect();
            w2.__atReady = {
              h: Math.round(b.height),
              y: Math.round(b.y),
              report: !!g.querySelector("[data-den-report]"),
            };
          }).observe(document.body, {
            subtree: true,
            attributes: true,
            attributeFilter: ["data-state"],
          });
          const t0 = performance.now();
          const look = () => {
            const g = document.querySelector(
              '[role="dialog"][data-state]',
            ) as HTMLElement | null;
            if (g && getComputedStyle(g).visibility !== "hidden") {
              const b = g.getBoundingClientRect();
              const k = [b.x, b.y, b.width, b.height].map(Math.round).join(",");
              if (w.__rects.at(-1) !== k) w.__rects.push(k);
              if (w.__tops.at(-1) !== Math.round(b.y))
                w.__tops.push(Math.round(b.y));
            }
            if (performance.now() - t0 < delay + 1500)
              requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        },
        [delay, inTime] as const,
      );
      await btn(p, "scout").click();
      await p.locator('.den-agd[data-state="ready"]').waitFor();
      await p.waitForTimeout(delay + 1600);
      const seen = await p.evaluate(() => {
        const w = window as unknown as {
          __rects: string[];
          __tops: number[];
          __placed: number;
        };
        const g = document.querySelector(".den-agd") as HTMLElement;
        const b = g.getBoundingClientRect();
        return {
          rects: w.__rects,
          tops: w.__tops,
          placed: w.__placed,
          atReady: (
            w as unknown as {
              __atReady: { h: number; y: number; report: boolean } | null;
            }
          ).__atReady,
          last: { h: Math.round(b.height), y: Math.round(b.y) },
          heldOpen:
            (w as unknown as { __heldOpen?: number }).__heldOpen ?? null,
        };
      });
      const openMs = (await p.evaluate(
        'import("/kit/busy.js").then((m) => m.OPEN_MS)',
      )) as number;
      return { p, openMs, ...seen };
    }

    it("#143: they open where they stay: shown once their details are in, never growing or moving after", async () => {
      if (skip()) return;
      const { p, rects, placed, atReady, last, heldOpen, openMs } =
        await openLate(150, true);
      expect(openMs).toBeGreaterThan(0);
      expect(heldOpen).toBe(openMs);
      expect(atReady?.report).toBe(true);
      expect(last).toEqual({ h: atReady?.h, y: atReady?.y });
      expect(rects).toHaveLength(1);
      expect(placed).toBe(1);
      expect(await p.locator(".den-agd").textContent()).toContain(
        "Count the notes in every folder",
      );
      expect(
        await p.evaluate(() => !!document.activeElement?.closest(".den-agd")),
      ).toBe(true);
      await p.context().close();
    }, 60_000);

    it("#143: details that come after they are shown fill in where they are: placed once, the top edge never moves", async () => {
      if (skip()) return;
      const { p, tops, placed, atReady, last } = await openLate(800);
      expect(atReady?.report).toBe(true);
      expect(last.y).toBe(atReady?.y);
      expect(placed).toBe(1);
      expect(tops).toHaveLength(1);
      const g = p.locator(".den-agd");
      expect(await g.textContent()).toContain(
        "Count the notes in every folder",
      );
      const b = (await g.boundingBox())!;
      expect(b.y + b.height).toBeLessThanOrEqual(900);
      expect(
        await p.evaluate(() => !!document.activeElement?.closest(".den-agd")),
      ).toBe(true);
      await p.context().close();
    }, 60_000);

    it("D50: a press outside closes them, with no click after it (a terminal eats clicks), and focus goes back to the row; a press inside, or in a menu over them, keeps them", async () => {
      if (skip()) return;
      const p = await open("north");
      await shown(p);
      await btn(p, "scout").click();
      await p.locator('.den-agd[data-state="ready"]').waitFor();
      const box = (await det(p).boundingBox())!;
      await p.mouse.click(box.x + box.width - 12, box.y + box.height - 8);
      expect(await det(p).count()).toBe(1);
      await p.evaluate(() => {
        const m = document.createElement("div");
        m.className = "den-pop";
        m.setAttribute("role", "menu");
        m.id = "d50-menu";
        m.style.cssText =
          "position:fixed;left:0;bottom:0;width:120px;height:40px;z-index:2147483647;background:#888";
        document.body.append(m);
      });
      const mb = (await p.locator("#d50-menu").boundingBox())!;
      await p.mouse.click(mb.x + 10, mb.y + 10);
      expect(await det(p).count()).toBe(1);
      await p.evaluate(() => document.getElementById("d50-menu")?.remove());
      const at = await p.evaluate(() => {
        const pop = document.querySelector(".den-agd")!;
        for (let y = 200; y < innerHeight - 10; y += 23)
          for (let x = innerWidth - 20; x > 20; x -= 37) {
            const el = document.elementFromPoint(x, y);
            if (
              el &&
              !pop.contains(el) &&
              !el.closest(
                "a, button, input, select, textarea, summary, [tabindex], .den-pop, dialog",
              )
            )
              return { x, y };
          }
        return null;
      });
      expect(at).not.toBeNull();
      await p.mouse.move(at!.x, at!.y);
      await p.mouse.down();
      await det(p).waitFor({ state: "detached" });
      await p.mouse.up();
      expect(
        await p.evaluate(() =>
          (document.activeElement as HTMLElement)
            ?.closest(".agst")
            ?.getAttribute("data-agent"),
        ),
      ).toBe("scout");
      expect(await btn(p, "scout").getAttribute("aria-expanded")).toBe("false");
      await p.context().close();
    }, 60_000);

    it("a runtime that can't resume: Start fresh is first, and there is no Resume", async () => {
      if (skip()) return;
      const p = await open("north");
      await shown(p);
      await btn(p, "lookout").click();
      await det(p).waitFor();
      const first = det(p).locator(".den-svp-acts .den-btn").first();
      expect(await first.getAttribute("data-agd")).toBe("fresh");
      expect(await first.getAttribute("class")).toContain("primary");
      expect(await det(p).locator('[data-agd="resume"]').count()).toBe(0);
      await p.context().close();
    }, 60_000);

    it("at 390px they are a bottom sheet inside the window, and touch closes them", async () => {
      if (skip()) return;
      const ctx = await browser!.newContext({
        viewport: { width: 390, height: 800 },
        hasTouch: true,
        isMobile: true,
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
      await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
      await p.waitForSelector("#agl:not([aria-busy]) .agr", {
        state: "attached",
        timeout: 20_000,
      });
      await shown(p);
      const openFromMenu = async () => {
        await row(p, "scout").locator('[data-act="row-more"]').tap();
        await p.getByRole("menuitem", { name: "Details" }).tap();
      };
      await openFromMenu();
      await det(p).waitFor();
      expect(await det(p).getAttribute("class")).toContain("den-sheet");
      const box = (await det(p).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(
        await p.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390);
      await p.locator(".den-svp-scrim").tap({ position: { x: 10, y: 10 } });
      await det(p).waitFor({ state: "detached" });
      for (let i = 0; i < 6; i++) {
        await openFromMenu();
        await det(p).waitFor();
        await p.locator(".den-svp-scrim").tap({ position: { x: 10, y: 10 } });
        await det(p).waitFor({ state: "detached" });
        await p.waitForTimeout(150);
        expect([
          i,
          await btn(p, "scout").evaluate((b) => b === document.activeElement),
        ]).toEqual([i, true]);
      }
      expect(errors).toEqual([]);
      await ctx.close();
    }, 90_000);
  });

  describe("D43: a link to one agent, /agents?agent=<id>&ws=<ws>", () => {
    it("a stopped agent's link opens its details by its row; the URL keeps ?ws= and drops ?agent=", async () => {
      if (skip()) return;
      const p = await open("north", "&agent=scout");
      const det = p.locator('.den-agd[role="dialog"]');
      await det.waitFor();
      expect(
        await row(p, "scout").locator(".agr").getAttribute("aria-expanded"),
      ).toBe("true");
      expect(await det.textContent()).toContain("reviewer");
      expect(
        await p.evaluate(() => !!document.activeElement?.closest(".den-agd")),
      ).toBe(true);
      const q = new URL(p.url()).searchParams;
      expect(q.get("ws")).toBe("north");
      expect(q.has("agent")).toBe(false);
      await p.context().close();
    }, 60_000);

    it("a link to an agent that isn't there says so, and opens nothing", async () => {
      if (skip()) return;
      const p = await open("north", "&agent=nobody");
      await p
        .getByText("No agent north / nobody here. It may have been removed.")
        .waitFor();
      expect(await p.locator(".den-agd").count()).toBe(0);
      expect(await p.locator(".pane").count()).toBe(0);
      await p.context().close();
    }, 60_000);
  });

  it("Resume continues the same conversation, in the agent's own cwd, and opens its pane", async () => {
    if (skip() || !PTY) return;
    const p = await open("north");
    const before = s!.made.length;
    const res = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname ===
        "/api/workspaces/north/agents/scout/resume",
    );
    await row(p, "scout").getByRole("button", { name: "Resume scout" }).click();
    expect((await res).status()).toBe(200);
    await p.waitForSelector(".pane .xterm", { timeout: 20_000 });
    const made = s!.made
      .slice(before)
      .filter((m) => m.opts.env?.DEN_AGENT === "agent:scout");
    expect(made).toHaveLength(1);
    const args = made[0].args;
    expect(
      args.slice(args.indexOf("--resume"), args.indexOf("--resume") + 2),
    ).toEqual(["--resume", TOKEN.scout]);
    expect(args).not.toContain("--session-id");
    expect(made[0].opts.cwd).toBe(s!.wsDir("north"));
    await p.waitForSelector(
      '#agl .agr[data-kind="agent"][data-state="running"]',
    );
    expect(await row(p, "scout").count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("Remove is one click; Undo in its toast brings the agent back", async () => {
    if (skip()) return;
    const p = await open("north");
    await row(p, "keeper").locator('[data-act="row-more"]').click();
    await p
      .locator('.den-pop[role="menu"] .den-mi', { hasText: "Remove" })
      .click();
    const toast = p.locator(".den-toast.den-toast-act");
    await toast.waitFor();
    expect((await toast.locator("span.den-tmsg").textContent())?.trim()).toBe(
      "Removed keeper",
    );
    await row(p, "keeper").waitFor({ state: "detached" });
    expect(fs.existsSync(path.join(s!.stateDir, "agents", "keeper.json"))).toBe(
      false,
    );
    await toast.getByRole("button", { name: "Undo" }).click();
    await row(p, "keeper").waitFor();
    expect(fs.existsSync(path.join(s!.stateDir, "agents", "keeper.json"))).toBe(
      true,
    );
    await p.context().close();
  }, 60_000);
});

describe("after a restart (AG-14.3)", () => {
  it("one line names the interrupted agents; Review marks them; Resume all resumes each with its token", async () => {
    if (skip() || !PTY) return;
    const p = await open("south");
    const note = p.locator('#agl .agnote[data-note="interrupted"]');
    await note.waitFor();
    expect((await note.textContent())?.replace(/\s+/g, " ").trim()).toMatch(
      /^2 agents were interrupted when .+ restarted · Resume all · Review$/,
    );
    const lnk = await note.locator('[data-act="review"]').evaluate((b) => {
      const c = getComputedStyle(b);
      return { size: c.fontSize, line: c.textDecorationLine };
    });
    expect(lnk).toEqual({ size: "12.5px", line: "underline" });
    for (const id of ["night", "dawn"])
      expect(await row(p, id).getAttribute("data-state")).toBe("interrupted");

    await note.getByRole("button", { name: "Review" }).click();
    expect(await p.locator("#agl .agst[data-review]").count()).toBe(2);

    const before = s!.made.length;
    const res = p.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/agents/resume-interrupted",
    );
    await note.getByRole("button", { name: "Resume all" }).click();
    expect((await res).status()).toBe(200);
    await note.waitFor({ state: "detached" });
    const made = s!.made.slice(before);
    expect(
      made
        .map((m) =>
          m.args.slice(
            m.args.indexOf("--resume"),
            m.args.indexOf("--resume") + 2,
          ),
        )
        .sort(),
    ).toEqual(
      [
        ["--resume", TOKEN.night],
        ["--resume", TOKEN.dawn],
      ].sort(),
    );
    for (const m of made) expect(m.opts.cwd).toBe(s!.wsDir("south"));
    await p.context().close();
  }, 60_000);
});

describe("Remove all stopped (AG-14.1b)", () => {
  it("removes every stopped agent in view, never a running one, with Undo", async () => {
    if (skip()) return;
    const p = await open("north");
    await p.locator('#agl [data-act="remove-stopped"]').click();
    const toast = p.locator(
      '[data-toasts] [data-toast]:has([data-toast-btn="undo"])',
    );
    await toast.waitFor();
    await p.waitForFunction(
      () => !document.querySelector("#agl .agst"),
      undefined,
      { timeout: 15_000 },
    );
    expect(await p.locator('#agl [data-act="remove-stopped"]').count()).toBe(0);
    if (PTY)
      expect(
        await p
          .locator('#agl .agr[data-kind="agent"][data-state="running"]')
          .count(),
      ).toBe(1);
    expect(
      fs.existsSync(path.join(s!.stateDir, "agents", "lookout.json")),
    ).toBe(false);
    await p.context().close();
  }, 60_000);

  it("asked for no admin password", () => {
    if (skip()) return;
    expect(withoutSigninIds(s!.log())).not.toMatch(/sudo/i);
    expect(fs.existsSync(s!.ran)).toBe(false);
  });

  it("still sees sudo in a log once the random sign-in ids are out", () => {
    const id = "-1S3k6MlSUdogi8j";
    const log = `signin-request start ${id}: opened\nsignin-request end ${id}: approved\n`;
    expect(withoutSigninIds(log)).not.toMatch(/sudo/i);
    for (const line of ["sudo rm -rf /tmp/x", "SUDO_ASKPASS=/tmp/ask"])
      expect(withoutSigninIds(`${log}${line}\n`)).toMatch(/sudo/i);
  });
});

describe("D25: Rename, visible, by touch or keyboard (D37: a running agent's)", () => {
  beforeAll(async () => {
    if (!s) return;
    const host = await connectHost(sessionPaths(s.stateDir).socket);
    const info = await host.start({
      name: "acme-north:namer",
      cwd: s.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    host.close();
    s.seed({
      id: "namer",
      persona: "planner",
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: "acme-north:namer",
      resumeToken: "55555555-5555-4555-8555-555555555555",
    });
  });

  async function rename(p: Page) {
    let last = "";
    let id: string | undefined;
    for (const t0 = Date.now(); Date.now() - t0 < 20_000; ) {
      last = await p.evaluate(async () =>
        (await fetch("/api/sessions?ws=north")).text(),
      );
      const rows = (
        JSON.parse(last) as {
          sessions: { id: string; agent?: string; state?: string }[];
        }
      ).sessions;
      id = rows.find((r) => r.agent === "namer" && r.state === "running")?.id;
      if (id) break;
      await p.waitForTimeout(500);
    }
    if (!id) throw new Error(`namer isn't running in /api/sessions: ${last}`);
    const agr = p.locator(
      `#agl .agr[data-kind="agent"][data-state="running"][data-id="${id}"]`,
    );
    await agr.waitFor({ state: "visible", timeout: 20_000 }).catch(() => {
      throw new Error(`namer's row ${id} isn't shown; /api/sessions: ${last}`);
    });
    await agr.click();
    const bar = p.locator(`.pane[data-id="${id}"] .bar2`);
    await bar.locator('[data-act="more"]').click();
    await p
      .locator('.den-pop[role="menu"] .den-mi', { hasText: "Rename…" })
      .click();
  }

  it("a running agent's Rename opens a dialog that names what peers will see, and Enter saves it", async () => {
    if (skip() || !PTY) return;
    const p = await open("north");
    await rename(p);
    const dlg = p.locator("#ag-rn");
    await dlg.waitFor({ state: "visible" });
    expect(await p.locator("#ag-rn-h").textContent()).toBe("Rename namer");
    expect(await p.locator("#ag-rn-help").textContent()).toMatch(
      /Other agents see it as \S+-north:namer from its next start or resume/,
    );
    await p.locator("#ag-rn-name").fill("Night watch");
    expect(await p.locator("#ag-rn-help").textContent()).toMatch(
      /\S+-north:Night watch/,
    );
    await p.locator("#ag-rn-name").press("Enter");
    await dlg.waitFor({ state: "hidden" });
    await p.waitForFunction(() =>
      [...document.querySelectorAll("#agl .agr .nm")].some((n) =>
        n.textContent?.includes("Night watch"),
      ),
    );
    const rec = JSON.parse(
      fs.readFileSync(path.join(s!.stateDir, "agents", "namer.json"), "utf-8"),
    ) as { displayName?: string };
    expect(rec.displayName).toBe("Night watch");
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("fits a 375px screen, with Cancel and Rename in view", async () => {
    if (skip() || !PTY) return;
    const p = await open("north");
    await p.setViewportSize({ width: 375, height: 700 });
    await rename(p);
    await p.locator("#ag-rn").waitFor({ state: "visible" });
    for (const sel of ["#ag-rn", "#ag-rn-cancel", "#ag-rn-go", "#ag-rn-name"]) {
      const b = (await p.locator(sel).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(375);
    }
    await p.locator("#ag-rn-cancel").click();
    await p.locator("#ag-rn").waitFor({ state: "hidden" });
    await p.context().close();
  }, 60_000);
});

describe("D37: Stopped (n), one line each, at the bottom", () => {
  beforeAll(() => {
    for (const [i, id] of ["east", "west", "mid"].entries())
      s?.seed({
        id,
        persona: "reviewer",
        workspace: "north",
        resumeToken: `6666666${i}-6666-4666-8666-666666666666`,
        stoppedAt: STOPPED_AT,
      });
  });
  const group = (p: Page) => p.locator("#agl details[data-stopped]");

  it("below the running ones; open for 3; a person's close or open is kept across a reload", async () => {
    if (skip()) return;
    const p = await open("north");
    await group(p).waitFor();
    expect((await group(p).locator("summary").textContent())?.trim()).toBe(
      "Stopped (3)",
    );
    expect(
      await p.evaluate(() => {
        const g = document.querySelector("#agl details[data-stopped]")!;
        return [...document.querySelectorAll("#agl .wsg")].pop() === g;
      }),
    ).toBe(true);
    for (const id of ["east", "west", "mid"]) {
      const b = (await row(p, id).boundingBox())!;
      expect(b.height).toBeLessThanOrEqual(40);
    }
    expect(await group(p).getAttribute("open")).not.toBeNull();
    if (process.env.DEN_AGENTS_SHOTS)
      await p.locator("#agl").screenshot({
        path: path.join(process.env.DEN_AGENTS_SHOTS, "d37-stopped.png"),
      });
    await group(p).locator("summary").click();
    expect(await group(p).getAttribute("open")).toBeNull();
    expect(await row(p, "east").isVisible()).toBe(false);
    await p.reload();
    await group(p).waitFor();
    expect(await group(p).getAttribute("open")).toBeNull();
    await p.waitForTimeout(5_000);
    expect(await group(p).getAttribute("open")).toBeNull();
    await group(p).locator("summary").focus();
    await p.keyboard.press("Enter");
    expect(await group(p).getAttribute("open")).not.toBeNull();
    await p.reload();
    await group(p).waitFor();
    expect(await group(p).getAttribute("open")).not.toBeNull();
    await row(p, "east").locator(".agr").focus();
    await p.keyboard.press("Tab");
    expect(
      await p.evaluate(
        () => (document.activeElement as HTMLElement)?.dataset.act,
      ),
    ).toBe("resume");
    await p.keyboard.press("Tab");
    expect(
      await p.evaluate(
        () => (document.activeElement as HTMLElement)?.dataset.act,
      ),
    ).toBe("row-more");
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("closed by default for more than 3", async () => {
    if (skip()) return;
    s?.seed({
      id: "late",
      persona: "reviewer",
      workspace: "north",
      resumeToken: "77777777-7777-4777-8777-777777777777",
      stoppedAt: STOPPED_AT,
    });
    const p = await open("north");
    await p.waitForFunction(
      () =>
        document
          .querySelector("#agl details[data-stopped] summary")
          ?.textContent?.includes("(4)"),
      undefined,
      { timeout: 15_000 },
    );
    expect(await group(p).getAttribute("open")).toBeNull();
    await p.context().close();
  }, 60_000);

  it("Resume works from the row", async () => {
    if (skip() || !PTY) return;
    const p = await open("north");
    await group(p).waitFor();
    if ((await group(p).getAttribute("open")) === null)
      await group(p).locator("summary").click();
    const res = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname ===
        "/api/workspaces/north/agents/east/resume",
    );
    await row(p, "east").getByRole("button", { name: "Resume east" }).click();
    expect((await res).status()).toBe(200);
    await row(p, "east").waitFor({ state: "detached", timeout: 15_000 });
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);
});

describe("D72: Move to project…", () => {
  it("moves a stopped agent from its ⋯ menu; it leaves this workspace's list and keeps its name", async () => {
    if (skip()) return;
    s!.seed({
      id: "rover",
      persona: "planner",
      workspace: "north",
      displayName: "Rover",
      resumeToken: "55555555-5555-4555-8555-555555555555",
      stoppedAt: STOPPED_AT,
    });
    const p = await open("north");
    const group = p.locator("#agl details[data-stopped]");
    if ((await group.getAttribute("open")) === null)
      await group.locator("summary").click();
    await row(p, "rover").locator('[data-act="row-more"]').click();
    await p
      .locator('.den-pop[role="menu"] .den-mi', {
        hasText: "Move to project…",
      })
      .click();
    const dlg = p.locator("#ag-mv[open]");
    await dlg.waitFor();
    expect(await p.textContent("#ag-mv-h")).toBe("Move Rover");
    expect(
      await p.$$eval("#ag-mv-ws option", (os) =>
        os.map((o) => (o as HTMLOptionElement).value),
      ),
    ).toEqual(["south"]);
    expect(await p.textContent("#ag-mv-help")).toMatch(
      /keeps its conversation, folder, name and services/,
    );
    expect(await p.isVisible("#ag-mv-now")).toBe(false);
    const res = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/workspaces/north/agents/rover/move",
    );
    await p.click("#ag-mv-go");
    expect((await res).status()).toBe(200);
    await dlg.waitFor({ state: "detached" }).catch(() => undefined);
    await p.waitForFunction(() => !document.querySelector("#ag-mv[open]"));
    await row(p, "rover").waitFor({ state: "detached", timeout: 15_000 });
    expect(readRecord(s!.stateDir, "rover")).toMatchObject({
      workspace: "south",
      displayName: "Rover",
    });
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("D71: an agent whose workspace was deleted shows, says why, and Move gives it one", async () => {
    if (skip()) return;
    s!.seed({
      id: "stray",
      persona: "planner",
      workspace: "gone",
      resumeToken: "66666666-6666-4666-8666-666666666666",
      stoppedAt: STOPPED_AT,
    });
    const p = await open("north");
    const note = '#agl .agnote[data-note="orphan"]';
    await p.waitForSelector(note, { timeout: 15_000 });
    expect(await p.textContent(note)).toBe(
      "stray has no project: its project was deleted. Give it one with ⋯ › Move to project….",
    );
    const group = p.locator("#agl details[data-stopped]");
    if ((await group.getAttribute("open")) === null)
      await group.locator("summary").click();
    const stray = p.locator('#agl .agst[data-agent="stray"]');
    await stray.locator('[data-act="row-more"]').click();
    await p
      .locator('.den-pop[role="menu"] .den-mi', {
        hasText: "Move to project…",
      })
      .click();
    await p.waitForSelector("#ag-mv[open]");
    await p.selectOption("#ag-mv-ws", "south");
    const res = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/workspaces/gone/agents/stray/move",
    );
    await p.click("#ag-mv-go");
    expect((await res).status()).toBe(200);
    await p.waitForSelector(note, { state: "detached", timeout: 15_000 });
    expect(readRecord(s!.stateDir, "stray")?.workspace).toBe("south");
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);
});

describe("den#156: a list that doesn't come doesn't freeze the Agents list", () => {
  it("a stuck list says so, keeps asking, and the note goes when a list comes", async () => {
    if (skip()) return;
    const p = await open("north");
    let mode: "ok" | "stuck" = "ok";
    let asked = 0;
    await p.route("**/api/sessions?ws=north", async (route) => {
      asked++;
      if (mode === "stuck") return;
      const r = await route.fetch();
      const body = { ...(await r.json()), refreshTimeoutSeconds: 1 };
      await route.fulfill({ response: r, json: body });
    });
    const note = p.locator('#agl [data-note="host"]');
    const before = asked;
    for (const t0 = Date.now(); asked === before && Date.now() - t0 < 15_000; )
      await p.waitForTimeout(200);
    expect(asked).toBeGreaterThan(before);
    mode = "stuck";
    const stuckAt = asked;
    await note.waitFor({ state: "visible", timeout: 15_000 });
    expect(await note.getAttribute("role")).toBe("status");
    expect(await note.textContent()).toMatch(
      /couldn't reach the terminal host/,
    );
    for (
      const t0 = Date.now();
      asked < stuckAt + 2 && Date.now() - t0 < 20_000;
    )
      await p.waitForTimeout(200);
    expect(asked).toBeGreaterThanOrEqual(stuckAt + 2);
    mode = "ok";
    await note.waitFor({ state: "detached", timeout: 15_000 });
    expect(await p.locator("#agl .agr").count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("a list that says the host didn't answer shows the same note", async () => {
    if (skip()) return;
    const p = await open("north");
    await p.route("**/api/sessions?ws=north", async (route) => {
      const r = await route.fetch();
      const body = {
        ...(await r.json()),
        hostError: "the terminal host did not answer within 10 s",
      };
      await route.fulfill({ response: r, json: body });
    });
    await p
      .locator('#agl [data-note="host"]')
      .waitFor({ state: "visible", timeout: 15_000 });
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);
});
