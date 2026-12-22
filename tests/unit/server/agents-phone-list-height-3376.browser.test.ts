import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
const AGENTS = 14;

async function startDoneAgent(): Promise<void> {
  const r = await asPerson(s!.stateDir, () =>
    fetch(`${s!.base}/api/workspaces/north/agents`, {
      method: "POST",
      headers: { ...denAuth(s!.stateDir), "content-type": "application/json" },
      body: JSON.stringify({ persona: "planner" }),
    }),
  );
  expect(r.status).toBe(200);
  const token = actorTokenOf(s!.made.at(-1)!.opts.env) ?? "";
  s!.made.at(-1)!.emit("> ");
  for (const body of [
    { event: "resumed", from: "prompt" },
    { event: "finished" },
  ]) {
    const said = await fetch(`${s!.base}/api/agents/self/attention`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    expect(said.status).toBe(200);
  }
}

beforeAll(async () => {
  try {
    const { webkit } = await import("playwright");
    browser = await launchBrowser(webkit);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: "agents:\n  max_concurrent: 20\n",
  });
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
  for (let i = 0; i < AGENTS; i++) await startDoneAgent();
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  await host.start({
    name: "acme-north:sh",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser || !s;

async function open(
  scheme: "light" | "dark",
  viewport = { width: 390, height: 844 },
  touch = true,
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport,
    hasTouch: touch,
    isMobile: touch,
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      globalThis.localStorage?.setItem(k, v);
  }, latest);
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, "/agents?ws=north");
  await p.waitForSelector('#agl [data-band="done"] button[data-kind]', {
    timeout: 20_000,
  });
  return p;
}

const measure = (p: Page) =>
  p.evaluate(() => {
    const box = (sel: string) =>
      document.querySelector(sel)!.getBoundingClientRect();
    const rows = [
      ...document.querySelectorAll('#agl [data-band="done"] button[data-kind]'),
    ];
    const bottom = (el: Element) => el.getBoundingClientRect().bottom;
    const last = rows.reduce((a, b) => (bottom(b) > bottom(a) ? b : a));
    const lastBottomBefore = last.getBoundingClientRect().bottom;
    last.scrollIntoView({ block: "end" });
    const lastBox = last.getBoundingClientRect();
    const out = {
      rows: rows.length,
      lastBottomBefore,
      listBottom: box("#aglc").bottom,
      listHeight: box("#aglc").height,
      dockTop: box("#den-dock").top,
      lastBottom: lastBox.bottom,
      pageOverflow: document.documentElement.scrollHeight - innerHeight,
      phoneList: document.body.hasAttribute("data-phone-list"),
      moved: !!document.querySelector('#agl [data-note="moved"]'),
    };
    for (let el = last.parentElement; el; el = el.parentElement)
      el.scrollTop = 0;
    return out;
  });

const shot = async (p: Page, name: string) => {
  const dir = process.env.DEN_SHOTS_DIR;
  if (dir) await p.screenshot({ path: path.join(dir, `${name}.png`) });
};

async function expectFills(p: Page): Promise<void> {
  const m = await measure(p);
  expect(m.phoneList).toBe(true);
  expect(m.rows).toBe(AGENTS);
  expect(m.lastBottomBefore).toBeGreaterThan(m.dockTop + 100);
  expect(Math.abs(m.listBottom - m.dockTop)).toBeLessThanOrEqual(2);
  expect(m.lastBottom).toBeLessThanOrEqual(m.dockTop + 1);
}

describe("issue 3376: the Agents list on a phone reaches the Runs bar", () => {
  it.each(["light", "dark"] as const)(
    "fills down to the Runs bar, the Runs bar shut and open, the notes shown and dismissed (%s)",
    async (scheme) => {
      if (skip()) return;
      const p = await open(scheme);
      await shot(p, `list-${scheme}`);
      await expectFills(p);
      await p.click('#den-dock [data-act="dock"]');
      await p.waitForSelector("#den-dock-out");
      await shot(p, `runs-open-${scheme}`);
      await expectFills(p);
      await p.click('#den-dock [data-act="dock"]');
      await p.waitForSelector("#den-dock-out", { state: "hidden" });
      expect((await measure(p)).moved).toBe(true);
      await p.click('#agl [data-act="dismiss-moved"]');
      await p.waitForSelector('#agl [data-note="moved"]', {
        state: "detached",
      });
      await expectFills(p);
      await p.context().close();
    },
    60_000,
  );

  it("the row's line runs under its more button, as in the issue 302 mock", async () => {
    if (skip()) return;
    const p = await open("light");
    const row = await p.evaluate(() => {
      const line = (el: Element) => getComputedStyle(el).borderTopWidth;
      const more = document.querySelector(
        '#agl [data-agent="planner"] [data-act="row-more"]',
      )!;
      const wrap = more.parentElement!;
      return {
        wrap: line(wrap),
        row: line(wrap.querySelector("button[data-kind]")!),
        moreEdge: getComputedStyle(more).borderTopColor,
      };
    });
    expect(row).toEqual({
      wrap: "1px",
      row: "0px",
      moreEdge: "rgba(0, 0, 0, 0)",
    });
    const tap = await p
      .locator('#agl [data-agent="planner"] [data-act="row-more"]')
      .boundingBox();
    expect(tap!.width).toBeGreaterThanOrEqual(44);
    expect(tap!.height).toBeGreaterThanOrEqual(44);
    await p.context().close();
  }, 60_000);

  it("a narrow desktop window keeps the list at 60% of the window", async () => {
    if (skip()) return;
    const p = await open("light", { width: 700, height: 900 }, false);
    const m = await measure(p);
    expect(m.phoneList).toBe(false);
    expect(m.listHeight).toBeLessThanOrEqual(900 * 0.6 + 1);
    expect(m.listHeight).toBeGreaterThan(900 * 0.6 - 40);
    await p.context().close();
  }, 60_000);
});
