import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { openSettingRow } from "./helpers/settings-popup.js";

type Engine = "chromium" | "webkit";
const ENGINES: Engine[] = ["chromium", "webkit"];
const browsers: Partial<Record<Engine, Browser>> = {};
let s: AgentsPageServer | null = null;
let latest = "";
const errors: string[] = [];
const ROW =
  'dialog[open] [data-entry="agents.keep_running"], dialog[open] [data-entry^="agents.keep_running|"]';
const PERSONAS = 'dialog[open] [data-entry^="agents.personas|"]';
const HELD_MS = 1500;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const e of ENGINES) browsers[e] = await launchBrowser(pw[e]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

const skip = () => !browsers.chromium || !browsers.webkit;

async function open(e: Engine): Promise<{ p: Page; landed: Promise<void> }> {
  const ctx = await browsers[e]!.newContext({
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
  const first = await ctx.newPage();
  await signInPage(first, s!.stateDir, s!.base, "/");
  await openSettingRow(first, s!.base, "agents.keep_running");
  const p = await ctx.newPage();
  p.on("pageerror", (x) => errors.push(`${e}: ${x.message}`));
  let done!: () => void;
  const landed = new Promise<void>((r) => (done = r));
  await p.route(/\/api\/personas(\?|$)/, async (route) => {
    await new Promise((r) => setTimeout(r, HELD_MS));
    await route.continue();
    setTimeout(done, 400);
  });
  await first.close();
  await p.goto(`${s!.base}/settings#agents.keep_running`);
  return { p, landed };
}

const rowBox = (p: Page) =>
  p.$eval(ROW, (el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, height: r.height };
  });

describe("issue 163: a link to a Settings row stays on it while late content loads", () => {
  it.each(ENGINES)(
    "%s: the row is in view after the persona list lands, and marked",
    async (e) => {
      if (skip()) return;
      const { p, landed } = await open(e);
      await landed;
      await p.waitForSelector(PERSONAS);
      await p.waitForTimeout(300);
      const { top, height } = await rowBox(p);
      expect({ e, top, inView: top >= 0 && top < 900 - height }).toEqual({
        e,
        top,
        inView: true,
      });
      expect(
        await p.$eval(ROW, (el) => el.contains(document.activeElement)),
      ).toBe(true);
      await p.context().close();
    },
    60_000,
  );

  it.each(ENGINES)(
    "%s: a scroll of your own while it settles is not undone",
    async (e) => {
      if (skip()) return;
      const { p, landed } = await open(e);
      await p.waitForSelector(ROW);
      await p.waitForTimeout(300);
      await p.mouse.move(900, 450);
      await p.mouse.wheel(0, -20000);
      await p.waitForTimeout(300);
      await landed;
      await p.waitForSelector(PERSONAS);
      await p.waitForTimeout(800);
      const top = await p.$eval(ROW, (el) => {
        let at = el.parentElement;
        while (at && at.scrollHeight <= at.clientHeight) at = at.parentElement;
        return at ? at.scrollTop : -1;
      });
      expect({ e, top }).toEqual({ e, top: 0 });
      await p.context().close();
    },
    60_000,
  );

  it("raised no page errors", () => {
    if (skip()) return;
    expect(errors).toEqual([]);
  });
});
