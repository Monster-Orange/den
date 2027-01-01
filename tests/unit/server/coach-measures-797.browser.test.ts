import { kitT } from "../../../packages/den-ui/src/strings.js";
import { footerSaved, pressFooterSave } from "./helpers/settings-popup.js";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Route } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ fresh: true });
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const MIN = 60_000;
const tokens = (input: number) => ({
  input,
  output: 2_000,
  cacheRead: 900_000,
  cacheWrite: 0,
  calls: 5,
});
const week = (agents: Record<string, unknown>) => ({
  at: "2026-12-29T12:00:00.000Z",
  idleMinutes: 10,
  agents,
});
const released = (
  agents: Record<string, unknown>,
  releases: Record<string, unknown>,
) => ({ ...week(agents), releases });
const MEASURES = {
  ok: true,
  thisWeek: "2026-12-27",
  weeks: {
    "2026-12-13": released(
      {
        builder: {
          project: "shop",
          tokens: tokens(50_000),
          idle: 20 * MIN,
          person: { z: 10 * MIN },
        },
      },
      { "acme/shop": { projects: ["shop"], count: 1 } },
    ),
    "2026-12-20": released(
      {
        builder: {
          project: "shop",
          tokens: tokens(100_000),
          idle: 40 * MIN,
          person: { a: 30 * MIN },
        },
        tester: { project: "depot", tokens: tokens(200_000), idle: 0 },
      },
      {
        "acme/shop": { projects: ["shop"], count: 2, leads: [120 * MIN] },
        "acme/depot": { projects: ["depot"], failed: "access" },
      },
    ),
  },
};
const PAGE = {
  ok: true,
  state: "idle",
  run: {
    lastAt: "2026-12-29T12:00:00.000Z",
    nextAt: null,
    progress: null,
    failed: null,
  },
  worth: [],
  also: [],
  earlier: [],
  unseenWorth: [],
};

const MEASURES_AT = "2026-12-29T12:00:00.000Z";

async function open(
  path: string,
  width = 1440,
  zone?: string,
  now = MEASURES_AT,
) {
  const ctx = await browser!.newContext({
    timezoneId: zone,
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(now));
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/api/coach/page", (r: Route) => r.fulfill({ json: PAGE }));
  await p.route("**/api/coach/measures", (r: Route) =>
    r.fulfill({ json: MEASURES }),
  );
  await signInPage(p, s!.stateDir, s!.base, path);
  const value = (key: string) =>
    p.locator(`[data-measure="${key}"] [data-value]`).textContent();
  const query = () => new URL(p.url()).searchParams;
  return { p, value, query };
}

const NEXT_YEAR = "2027-01-02T12:00:00.000Z";
const VIEW = "/server-agent?tab=coach&view=measures";

describe("issue 797: the Measures view", () => {
  it("Findings opens first; Measures is a second view of the Coach", async () => {
    if (!browser) return;
    const { p, query } = await open("/server-agent?tab=coach");
    await p.waitForSelector("[data-coach-page] [data-den-tabs]");
    expect(await p.locator("[data-measures]").count()).toBe(0);
    await p.locator('[data-den-tabs] [data-id="measures"]').click();
    await p.waitForSelector("[data-measures]");
    expect(query().get("view")).toBe("measures");
    await p.context().close();
  });

  it("names the week's own days in a zone 14 hours ahead", async () => {
    if (!browser) return;
    const { p } = await open(VIEW, 1440, "Pacific/Kiritimati");
    await p.waitForSelector("[data-measures]");
    const range = await p.locator("[data-week-range]").textContent();
    expect(range!.match(/\d+/g)).toEqual(["20", "26"]);
    await p.context().close();
  });

  it("names the same days with their year once the next year has begun", async () => {
    if (!browser) return;
    const { p } = await open(VIEW, 1440, "Pacific/Kiritimati", NEXT_YEAR);
    await p.waitForSelector("[data-measures]");
    const range = await p.locator("[data-week-range]").textContent();
    expect(range!.match(/\d+/g)).toEqual(["20", "2026", "26", "2026"]);
    await p.context().close();
  });

  it("opens on the last full week; a missing number says so, never 0", async () => {
    if (!browser) return;
    const { p, value } = await open(VIEW);
    await p.waitForSelector('[data-measures][data-week="2026-12-20"]');
    expect(await value("input")).toBe("0.30 M");
    expect(await value("person")).toBe("30 min");
    expect(await value("idle")).toBe("40 min");
    expect(await p.locator('[data-measure="queue"][data-none]').count()).toBe(
      1,
    );
    expect(await p.locator("[data-row]").count()).toBe(2);
    await p.context().close();
  });

  it("lines up the agent table, and shows the week before for each wait", async () => {
    if (!browser) return;
    const { p } = await open(VIEW);
    await p.waitForSelector("[data-row]");
    for (const key of ["person", "idle"])
      expect(
        await p.locator(`[data-measure="${key}"] [data-before]`).count(),
      ).toBe(1);
    const style = (sel: string, prop: "textAlign" | "textDecorationLine") =>
      p
        .locator(sel)
        .evaluateAll(
          (all, k) => [...new Set(all.map((e) => getComputedStyle(e)[k]))],
          prop,
        );
    expect(await style("[data-row] td", "textAlign")).toEqual(["right"]);
    expect(await style(".cp-t thead th + th", "textAlign")).toEqual(["right"]);
    expect(await style("[data-row] th button", "textDecorationLine")).toEqual([
      "underline",
    ]);
    await p.context().close();
  });

  it("with no next run, links to the run-time setting", async () => {
    if (!browser) return;
    const { p } = await open(VIEW);
    await p.waitForSelector('[data-part="run"]');
    expect(await p.locator('[data-part="run"] a').getAttribute("href")).toBe(
      "/?settings=agents.coach_run_at",
    );
    await p.context().close();
  });

  it("week, project and agent change the numbers and stay after a reload", async () => {
    if (!browser) return;
    const { p, value, query } = await open(VIEW);
    await p.waitForSelector("[data-measures]");
    await p.locator('[data-pick="project"]').selectOption("depot");
    expect(await value("input")).toBe("0.20 M");
    await p.locator('[data-pick="project"]').selectOption("");
    await p.locator('[data-pick="agent"]').selectOption("builder");
    expect(query().get("agent")).toBe("builder");
    expect(query().get("project")).toBe("shop");
    await p.locator('[data-week-step="-1"]').click();
    expect(query().get("week")).toBe("2026-12-13");
    await p.reload();
    await p.waitForSelector('[data-measures][data-week="2026-12-13"]');
    expect(await value("input")).toBe("50 k");
    await p.context().close();
  });

  it("a week before the first count has one button to the first one", async () => {
    if (!browser) return;
    const { p } = await open(`${VIEW}&week=2026-12-06`);
    await p.waitForSelector('[data-note="not-counted"]');
    expect(await p.locator("[data-measure]").count()).toBe(0);
    await p.locator('[data-note="not-counted"] button').click();
    await p.waitForSelector('[data-measures][data-week="2026-12-13"]');
    await p.context().close();
  });

  it("at 390 px nothing scrolls sideways, and controls are 44 px high", async () => {
    if (!browser) return;
    const { p } = await open(VIEW, 390);
    await p.waitForSelector("[data-row]");
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    for (const sel of ['[data-week-step="-1"]', '[data-pick="agent"]'])
      expect(
        (await p.locator(sel).boundingBox())!.height,
      ).toBeGreaterThanOrEqual(44);
    const lefts = await p
      .locator("[data-measure]")
      .evaluateAll((all) => [
        ...new Set(all.map((e) => Math.round(e.getBoundingClientRect().left))),
      ]);
    expect(lefts).toHaveLength(1);
    expect(errors).toEqual([]);
    await p.context().close();
  });

  it("releases that couldn't be read say why and link to GitHub settings", async () => {
    if (!browser) return;
    const { p } = await open(VIEW);
    await p.waitForSelector('[data-releases="access"]');
    expect(await p.locator('[data-measure="freq"]').count()).toBe(0);
    expect(
      await p.locator('[data-releases="access"] a').getAttribute("href"),
    ).toBe("/?settings=server.github_watch_interval");
    await p.context().close();
  });

  it("counts a project's releases; failures and fix time have no data", async () => {
    if (!browser) return;
    const { p, value } = await open(`${VIEW}&project=shop`);
    await p.waitForSelector('[data-measure="freq"]');
    expect(await value("freq")).toBe("2");
    expect(await value("lead")).toBe("2 h");
    expect(
      await p.locator('[data-measure="lead"] [data-before="none"]').count(),
    ).toBe(1);
    for (const key of ["fail", "fix"])
      expect(
        await p.locator(`[data-measure="${key}"][data-none]`).count(),
      ).toBe(1);
    await p.context().close();
  });

  it("with one agent picked, releases point back to the project", async () => {
    if (!browser) return;
    const { p, query } = await open(`${VIEW}&project=shop&agent=builder`);
    await p.locator('[data-releases="agent"] button').click();
    await p.waitForSelector('[data-measure="freq"]');
    expect([query().get("agent"), query().get("project")]).toEqual([
      null,
      "shop",
    ]);
    await p.context().close();
  });

  it("the idle card links to the idle-time setting, which saves", async () => {
    if (!browser) return;
    const { p } = await open(VIEW);
    await p.waitForSelector('[data-measure="idle"] a');
    expect(
      await p.locator('[data-measure="idle"] a').getAttribute("href"),
    ).toBe("/?settings=agents.coach_idle_minutes");
    await p.locator('[data-measure="idle"] a').click();
    const input = p.locator('[data-entry="agents.coach_idle_minutes"] input');
    await input.waitFor();
    expect(await input.inputValue()).toBe("10");
    await input.fill("25");
    await input.blur();
    await pressFooterSave(p);
    await footerSaved(p, kitT("en", "kit.dn.savedNow"));
    await p.goto(`${s!.base}/?settings=agents.coach_idle_minutes`);
    await input.waitFor();
    await expect(input.inputValue()).resolves.toBe("25");
    await p.context().close();
  });
});
