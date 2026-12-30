import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { tempDirs } from "../../temp-dirs";
import type { Browser, Page } from "playwright";
import type {
  CoachPage,
  CoachPageFinding,
  CoachPageState,
} from "../../../src/coach/page-shape.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const makeTemp = tempDirs();
const ISLANDS = path.resolve(
  __dirname,
  "../../../src/ui/server/public/islands",
);
const KIT = path.resolve(__dirname, "../../../packages/den-ui/src");
const SHOTS = makeTemp("coach-3137-shots-");
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [] });
});

const HTML = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/kit/tokens.css"><link rel="stylesheet" href="/kit/button.css">
<style>body{margin:0;padding:16px;background:var(--bg);color:var(--text);font:15px system-ui,sans-serif}</style></head>
<body><div id="root"></div>
<script type="module">
import { mountCoach } from "/islands/coach.js";
window.calls = [];
const t = (k, v) => v ? k + "|" + JSON.stringify(v) : k;
const get = async () => (await fetch("/api/coach/page")).json();
window.mountOk = mountCoach(document.getElementById("root"), {
  t,
  lang: "en",
  when: (iso) => "W(" + iso + ")",
  load: get,
  refresh: () => window.denQuery.invalidate(["coach", "page"]),
  run: async () => { window.calls.push(["run"]); },
  turnOn: async () => { window.calls.push(["turnOn"]); },
  dismiss: async (b) => { window.calls.push(["dismiss", b.dataset.id]); },
  tell: async (b) => { window.calls.push(["tell", b.dataset.id]); },
  start: async (b, agent, project) => { window.calls.push(["start", b.dataset.id, agent, project]); },
  improve: (b) => { window.calls.push(["improve", b.dataset.id]); },
  extra: (id) => window.__extra?.[id] ?? null,
  foot: () => "",
  subscribe: (fn) => { window.__bump = () => { window.__v = (window.__v || 0) + 1; fn(); }; return () => {}; },
  version: () => window.__v || 0,
  numbers: (el) => { el.innerHTML = '<p data-numbers-inside>numbers</p>'; },
  numbersHead: () => 'numbers-head',
  day: (iso) => new Date(iso).toDateString(),
  clock: (iso) => new Date(iso).toTimeString(),
});
</script></body></html>`;

const f = (
  id: string,
  agent: string,
  improve: boolean,
  over: Partial<CoachPageFinding> = {},
): CoachPageFinding => ({
  id,
  kind: id.slice(0, id.indexOf(":")),
  agent,
  project: "warehouse",
  cost: { count: 84, unit: "stops" },
  improved: null,
  canImprove: improve,
  ...over,
});

const worth = [
  f("denials:night-tests", "night-tests", true, {
    detail: { perDay: 12 },
    improved: { at: "2026-12-12T10:00:00Z", before: 41, after: 12 },
  }),
  f(
    "polling:hub-worker-group-search-archives",
    "hub-worker-group-search-archives",
    true,
  ),
  f(
    "ask_r12:release-notes-writer-north-south",
    "release-notes-writer-north-south",
    true,
  ),
];
const also = [
  f(
    "no_rotation:hub-worker-group-search-archives",
    "hub-worker-group-search-archives",
    false,
  ),
  f("msg_repeat:planner", "planner", false),
];
const earlier = [
  f("transcript_size:night-tests", "night-tests", false, {
    improved: { at: "2026-12-10T10:00:00Z", before: 38, after: 6 },
  }) as CoachPage["earlier"][number],
];

const base: CoachPage = {
  ok: true,
  state: "idle",
  run: {
    lastAt: "2026-12-18T14:10:00Z",
    nextAt: "2026-12-19T14:00:00Z",
    progress: null,
    failed: null,
  },
  worth,
  also,
  earlier,
  unseenWorth: [],
};

const STATES: Record<string, CoachPage> = {
  first: {
    ...base,
    state: "first",
    run: { ...base.run, lastAt: null },
    worth: [],
    also: [],
    earlier: [],
  },
  idle: base,
  none: { ...base, worth: [], also: [] },
  running: {
    ...base,
    state: "running",
    run: { ...base.run, progress: { done: 3, total: 5 } },
  },
  failed: {
    ...base,
    state: "failed",
    run: {
      ...base.run,
      failed: {
        at: "2026-12-18T14:10:00Z",
        agentId: "night-tests",
        reasonCode: "file_being_written",
        retryHelps: true,
      },
    },
  },
  failedNoHelp: {
    ...base,
    state: "failed",
    run: {
      ...base.run,
      failed: {
        at: "2026-12-18T14:10:00Z",
        agentId: "night-tests",
        reasonCode: "record_missing",
        retryHelps: false,
      },
    },
  },
  off: { ...base, state: "off" as CoachPageState, worth: [], also: [] },
};

async function open(
  pageFor: CoachPage | ((p: Page) => Promise<CoachPage>),
  width = 1280,
  scheme: "light" | "dark" = "light",
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: width === 390 ? 844 : 800 },
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  const page = typeof pageFor === "function" ? await pageFor(p) : pageFor;
  await p.route("http://den.test/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/")
      return route.fulfill({ contentType: "text/html", body: HTML });
    if (u.pathname.startsWith("/islands/"))
      return route.fulfill({
        contentType: "text/javascript",
        body: fs.readFileSync(path.join(ISLANDS, path.basename(u.pathname))),
      });
    if (u.pathname.startsWith("/kit/"))
      return route.fulfill({
        contentType: "text/css",
        body: fs.readFileSync(path.join(KIT, path.basename(u.pathname))),
      });
    if (u.pathname === "/api/coach/page") return route.fulfill({ json: page });
    return route.fulfill({ status: 404, body: "" });
  });
  await p.goto("http://den.test/");
  await p.waitForSelector("[data-coach-page]");
  return p;
}

const parts = (p: Page) =>
  p.$$eval("[data-coach-page] [data-part]", (els) =>
    els.map((e) => (e as HTMLElement).dataset.part),
  );

describe("3137: the Coach page island, every state", () => {
  for (const [name, page] of Object.entries(STATES))
    for (const width of [1280, 390])
      for (const scheme of ["light", "dark"] as const)
        it(`${name} at ${width} px, ${scheme}: its state, and no sideways scroll`, async () => {
          if (!browser) return;
          const p = await open(page, width, scheme);
          expect(await p.getAttribute("[data-coach-page]", "data-state")).toBe(
            page.state,
          );
          const over = await p.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(over).toBeLessThanOrEqual(0);
          await p.screenshot({
            path: path.join(SHOTS, `${name}-${width}-${scheme}.png`),
            fullPage: true,
          });
          await p.context().close();
        });
});

describe("3137: the page's order and each state's parts", () => {
  it("idle: run line, Worth doing, Also seen, earlier changes, All numbers", async () => {
    if (!browser) return;
    const p = await open(base);
    expect(await parts(p)).toEqual([
      "run",
      "worth",
      "also",
      "earlier",
      "numbers",
    ]);
    await p.context().close();
  });

  it("All numbers is folded, and what is inside is drawn by the page's own view", async () => {
    if (!browser) return;
    const p = await open(base);
    expect(
      await p.$eval(
        "[data-part=numbers]",
        (e) => (e as HTMLDetailsElement).open,
      ),
    ).toBe(false);
    expect(await p.$("[data-numbers-inside]")).not.toBeNull();
    expect((await p.textContent("[data-part=numbers] summary"))!.trim()).toBe(
      "numbers-head",
    );
    expect(
      await p.$eval(
        "[data-part=numbers] summary",
        (e) => getComputedStyle(e).display,
      ),
    ).toBe("list-item");
    await p.context().close();
  });

  it("worth findings keep the server's order, also-seen ones have no Improve", async () => {
    if (!browser) return;
    const p = await open(base);
    expect(
      await p.$$eval("[data-part=worth] [data-finding]", (e) =>
        e.map((x) => (x as HTMLElement).dataset.finding),
      ),
    ).toEqual(worth.map((w) => w.id));
    expect(await p.$$("[data-part=also] [data-act=improve]")).toHaveLength(0);
    expect(await p.$$("[data-part=also] [data-act=tell]")).toHaveLength(2);
    expect(await p.$$("[data-part=also] [data-act=dismiss]")).toHaveLength(2);
    await p.context().close();
  });

  it("an improved finding says so on the finding; an earlier change shows its numbers", async () => {
    if (!browser) return;
    const p = await open(base);
    const line = await p.textContent(
      "[data-finding='denials:night-tests'] [data-improved]",
    );
    expect(line).toContain("co.pg.improved");
    expect(line).toContain("co.pg.down.per_day");
    expect(line).toMatch(/41.*12/);
    const early = (await p.textContent("[data-part=earlier]"))!;
    expect(early).toContain("co.pg.earlier.line");
    expect(early).toContain("co.pg.down.mb");
    expect(early).toContain("co.pg.did.transcript_size");
    expect(early).not.toContain("co.pg.cost.");
    expect(early).not.toContain("co.pg.title.");
    await p.context().close();
  });

  it("a change is worded by what is measured, and says when it got worse", async () => {
    if (!browser) return;
    const at = "2026-12-12T10:00:00Z";
    const of = (kind: string, before: number, after: number | null) =>
      f(`${kind}:a`, "a", true, { improved: { at, before, after } });
    const p = await open({
      ...base,
      worth: [
        of("subagent_opus", 90, 20),
        of("ask_r12", 40, 80),
        of("polling", 10, 30),
        of("ask_wait", 15, 15),
        of("msg_repeat", 9, 2),
      ],
    });
    const line = (kind: string) =>
      p.textContent(`[data-finding='${kind}:a'] [data-improved]`);
    for (const [kind, head, change] of [
      ["subagent_opus", "co.pg.improved", "co.pg.down.percent"],
      ["ask_r12", "co.pg.improved", "co.pg.up.percent"],
      ["polling", "co.pg.worse", "co.pg.up.per_day"],
      ["ask_wait", "co.pg.same", "15"],
      ["msg_repeat", "co.pg.improved", "co.pg.down.count"],
    ]) {
      const text = (await line(kind!))!;
      expect(text.startsWith(`${head}|`)).toBe(true);
      expect(text).toContain(change);
    }
    await p.context().close();
  });

  it("first visit: Run now is primary and there is no list", async () => {
    if (!browser) return;
    const p = await open(STATES.first!);
    expect(await p.getAttribute("[data-act=run]", "class")).toContain(
      "primary",
    );
    expect(await p.$("[data-part=worth]")).toBeNull();
    expect(await p.$("[data-note=first]")).not.toBeNull();
    await p.context().close();
  });

  it("with a report, Run now is not primary", async () => {
    if (!browser) return;
    const p = await open(base);
    expect(await p.getAttribute("[data-act=run]", "class")).not.toContain(
      "primary",
    );
    await p.context().close();
  });

  it("running: progress 3 of 5 and the last list stays below", async () => {
    if (!browser) return;
    const p = await open(STATES.running!);
    expect(await p.getAttribute("[role=progressbar]", "aria-valuenow")).toBe(
      "60",
    );
    expect(await p.textContent("[data-part=run]")).toContain('"done":3');
    expect(await p.$$("[data-part=worth] [data-finding]")).toHaveLength(3);
    await p.context().close();
  });

  it("failed: names the agent and the reason code, says if Run again helps, keeps the list", async () => {
    if (!browser) return;
    const p = await open(STATES.failed!);
    const run = (await p.textContent("[data-part=run]"))!;
    expect(run).toContain("night-tests");
    expect(run).toContain("W(2026-12-18T14:10:00Z)");
    const titles = (await p.textContent("[data-part=worth]"))!;
    expect(titles).toContain(
      'co.pg.title.denials|{"agent":"night-tests","n":12}',
    );
    expect(titles).toContain(
      'co.pg.title.polling|{"agent":"hub-worker-group-search-archives"}',
    );
    expect(run).toContain("co.pg.reason.file_being_written");
    expect(run).toContain("co.pg.failed.retry");
    expect(run).not.toContain("co.pg.failed.noretry");
    expect(await p.$$("[data-part=worth] [data-finding]")).toHaveLength(3);
    await p.context().close();
    const q = await open(STATES.failedNoHelp!);
    const again = (await q.textContent("[data-part=run]"))!;
    expect(again).toContain("co.pg.reason.record_missing");
    expect(again).toContain("co.pg.failed.noretry");
    await q.context().close();
  });

  it("off: one line and Turn on, which turns it on at once", async () => {
    if (!browser) return;
    const p = await open(STATES.off!);
    expect(await p.$("[data-act=turn-on]")).not.toBeNull();
    expect(await p.$("[data-part=worth]")).toBeNull();
    await p.click("[data-act=turn-on]");
    expect(await p.evaluate(() => (window as any).calls)).toEqual([["turnOn"]]);
    await p.context().close();
  });

  it("nothing worth doing: says so, and the earlier changes stay", async () => {
    if (!browser) return;
    const p = await open(STATES.none!);
    expect(await p.$("[data-note=none-worth]")).not.toBeNull();
    expect(await p.$("[data-part=worth]")).toBeNull();
    expect(await p.$("[data-part=earlier]")).not.toBeNull();
    await p.context().close();
  });
});

describe("3137: a finding's buttons", () => {
  it("a failed first run shows the failure and Run again, and no list", async () => {
    if (!browser) return;
    const p = await open({
      ...STATES.failed!,
      run: { ...STATES.failed!.run, lastAt: null },
      worth: [],
      also: [],
      earlier: [],
    });
    const line = (await p.textContent("[data-part=run]"))!;
    expect(line).not.toContain("co.pg.failed.shown");
    expect(await p.$("[data-act=run]")).not.toBeNull();
    expect(await p.$("[data-note=none-worth]")).toBeNull();
    await p.context().close();
  });

  it("a failure that names no agent says none, and does not advise against running again", async () => {
    if (!browser) return;
    const p = await open({
      ...STATES.failed!,
      run: {
        ...STATES.failed!.run,
        failed: {
          at: "2026-12-18T14:00:00Z",
          agentId: "",
          reasonCode: "read_failed",
          retryHelps: false,
        },
      },
    });
    const line = (await p.textContent("[data-part=run]"))!;
    expect(line).toContain("co.pg.failed.general");
    expect(line).not.toContain("co.pg.failed.noretry");
    await p.context().close();
  });

  it("the first run says when it runs each morning", async () => {
    if (!browser) return;
    const p = await open(STATES.first!);
    expect(await p.textContent("[data-note=first]")).toContain('"time"');
    await p.context().close();
  });

  it("on a phone Run now, Run again and Turn on are 44 px high", async () => {
    if (!browser) return;
    for (const state of ["first", "failed", "off"]) {
      const p = await open(STATES[state]!, 390);
      const box = (await p.locator("[data-part=run] button").boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      await p.context().close();
    }
  });

  for (const width of [1280, 390])
    it(`at ${width} px: Dismiss, Tell, Improve on one line, Improve last`, async () => {
      if (!browser) return;
      const p = await open(base, width);
      const rows = await p.$$eval("[data-finding]", (els) =>
        els.map((el) =>
          [...el.querySelectorAll("[data-act]")].map((b) => {
            const r = b.getBoundingClientRect();
            return {
              act: (b as HTMLElement).dataset.act,
              top: Math.round(r.top),
              h: Math.round(r.height),
            };
          }),
        ),
      );
      for (const row of rows.filter((r) => r.length)) {
        expect(new Set(row.map((b) => b.top)).size).toBe(1);
        const acts = row.map((b) => b.act);
        expect(acts.slice(0, 2)).toEqual(["dismiss", "tell"]);
        if (acts.length === 3) expect(acts[2]).toBe("improve");
        if (width === 390)
          for (const b of row) expect(b.h).toBeGreaterThanOrEqual(44);
      }
      await p.context().close();
    });

  it("Tell reads as one word and its screen-reader label names the agent", async () => {
    if (!browser) return;
    const p = await open(base);
    const sel = "[data-finding='msg_repeat:planner'] [data-act=tell]";
    expect(await p.textContent(sel)).toBe("co.pg.tell");
    const label = await p.getAttribute(sel, "aria-label");
    expect(label).toContain("co.im.tell");
    expect(label).toContain('"agent":"planner"');
    await p.context().close();
  });

  it("an Improve that is waiting, applied, denied or failed changes the finding's buttons", async () => {
    if (!browser) return;
    const p = await open(base);
    const id = "polling:hub-worker-group-search-archives";
    const acts = () =>
      p.$$eval(`[data-finding='${id}'] [data-act]`, (els) =>
        els.map((e) => (e as HTMLElement).dataset.act),
      );
    for (const [state, want] of [
      ["waiting", []],
      ["applied", ["dismiss"]],
      ["denied", ["dismiss", "tell", "improve"]],
      ["failed", ["dismiss", "tell", "improve"]],
    ] as const) {
      await p.evaluate(
        ([k, st]) => {
          const w = window as any;
          w.__extra = {
            [k!]: { state: st, html: `<i data-apply-state="${st}">x</i>` },
          };
          w.__bump();
        },
        [id, state],
      );
      await p.waitForSelector(
        `[data-finding='${id}'] [data-apply-state=${state}]`,
      );
      expect(await acts()).toEqual(want);
    }
    await p.context().close();
  });

  it("a run today and the next tomorrow are said by their day", async () => {
    if (!browser) return;
    const p = await open(async (tab) => {
      const [lastAt, nextAt] = await tab.evaluate(() =>
        [0, 1].map((add) => {
          const d = new Date();
          d.setDate(d.getDate() + add);
          d.setHours(6, 0, 0, 0);
          return d.toISOString();
        }),
      );
      return { ...base, run: { ...base.run, lastAt, nextAt } };
    });
    const line = (await p.textContent("[data-part=run]"))!;
    expect(line).toContain("co.pg.today");
    expect(line).toContain("co.pg.tomorrow");
    await p.context().close();
  });

  it("the buttons call the page: dismiss, tell, improve, run, each with its id", async () => {
    if (!browser) return;
    const p = await open(base);
    const id = "polling:hub-worker-group-search-archives";
    await p.click(`[data-finding='${id}'] [data-act=improve]`);
    await p.click(`[data-finding='${id}'] [data-act=tell]`);
    await p.click(`[data-finding='${id}'] [data-act=dismiss]`);
    await p.click("[data-act=run]");
    expect(await p.evaluate(() => (window as any).calls)).toEqual([
      ["improve", id],
      ["tell", id],
      ["dismiss", id],
      ["run"],
    ]);
    await p.context().close();
  });
});

describe("3379: a told row and an applied row", () => {
  const page: CoachPage = {
    ...base,
    worth: [
      f("denials:night-tests", "night-tests", false, {
        applied: { at: "2026-12-22T10:42:00Z", undo: true },
      }),
    ],
    also: [
      f("msg_repeat:planner", "planner", false, {
        told: "2026-12-22T10:51:00Z",
      }),
    ],
  };

  it("applied shows the time and Undo, with no Tell; told shows when instead of Tell", async () => {
    if (!browser) return;
    STATES.told = page;
    const p = await open(page);
    const row = "[data-part=worth] [data-finding]";
    expect(await p.$(`${row} [data-applied]`)).not.toBeNull();
    expect(await p.$(`${row} [data-act=coach-unapply]`)).not.toBeNull();
    expect(await p.$(`${row} [data-act=tell]`)).toBeNull();
    const told = "[data-part=also] [data-finding]";
    expect(await p.$(`${told} [data-told]`)).not.toBeNull();
    expect(await p.$(`${told} [data-act=tell]`)).toBeNull();
    expect(await p.$(`${told} [data-act=dismiss]`)).not.toBeNull();
    await p.context().close();
  });
});

describe("3379: an agent that isn't running", () => {
  const page: CoachPage = {
    ...base,
    worth: [f("polling:sleeper", "sleeper", true, { stopped: true })],
    also: [
      f("msg_repeat:planner", "planner", false, {
        stopped: true,
        waits: true,
        told: "2026-12-22T11:30:00Z",
      }),
    ],
  };

  for (const width of [1280, 390])
    it(`at ${width} px: the row says so under its title and offers Start before Tell`, async () => {
      if (!browser) return;
      STATES.sleeping = page;
      const p = await open(page, width);
      const row = "[data-part=worth] [data-finding]";
      expect(await p.textContent(`${row} small [data-stopped]`)).toContain(
        "co.pg.notrunning",
      );
      expect(await p.$$(`${row} [data-stopped]`)).toHaveLength(1);
      expect(
        await p.$$eval(`${row} [data-act]`, (els) =>
          els.map((e) => (e as HTMLElement).dataset.act),
        ),
      ).toEqual(["dismiss", "start", "tell", "improve"]);
      await p.click(`${row} [data-act=start]`);
      expect(await p.evaluate(() => (window as any).calls)).toEqual([
        ["start", "polling:sleeper", "sleeper", "warehouse"],
      ]);
      const told = "[data-part=also] [data-finding]";
      expect(await p.textContent(`${told} [data-told]`)).toContain(
        "co.pg.told.waits",
      );
      expect(await p.$(`${told} [data-act=start]`)).not.toBeNull();
      expect(await p.$(`${told} [data-act=tell]`)).toBeNull();
      await p.context().close();
    });
  it("at 390 px a long name's Start stays whole and inside the card", async () => {
    if (!browser) return;
    const agent = "hub-worker-group-search-archives";
    STATES.sleepingLong = {
      ...base,
      worth: [f(`polling:${agent}`, agent, true, { stopped: true })],
      also: [],
    };
    const p = await open(STATES.sleepingLong, 390);
    const bad = await p.$$eval(
      "[data-part=worth] [data-act]",
      (els) =>
        els.filter((el) => {
          const b = el.getBoundingClientRect();
          const card = el.closest("li")!.getBoundingClientRect();
          return (
            el.scrollWidth > el.clientWidth ||
            b.left < card.left + 8 ||
            b.right > card.right - 8
          );
        }).length,
    );
    expect(bad).toBe(0);
    await p.context().close();
  });
});
