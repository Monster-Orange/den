import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { settledPane } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { watchPage } from "./helpers/stuck-page.js";

type Engine = "chromium" | "webkit";
const ENGINES: Engine[] = ["chromium", "webkit"];
const SIZES = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];
const SHOTS = process.env.DEN455_SHOTS?.trim() || "";
const reports = new WeakMap<Page, ReturnType<typeof watchPage>>();
const CASES = ENGINES.flatMap((e) =>
  SIZES.map((v) => [e, v.width, v] as const),
);
const browsers: Partial<Record<Engine, Browser>> = {};
let s: AgentsPageServer | null = null;

const TARGET = "/settings#agents.hub_skills";
const LINKED = `[Skills from Hub](${TARGET}) (\`${TARGET}\`)`;
const OTHER_PATH = "[w](/settings#appearance) (`/elsewhere`)";
const PLAIN = [
  "[a](//host.test/x)",
  "[b](/\\host.test)",
  "[c](javascript:void0)",
  "[d](https://host.test/x)",
  "[e](settings)",
  "<img src=x onerror=alert(1)>",
];
const QUOTED = '[f](/x"onmouseover="y)';
const IN_CODE = "[g](/settings)";
const ENTRY = {
  version: "99.0.0",
  date: "2026-12-29",
  sections: {
    Fixed: [LINKED, OTHER_PATH, ...PLAIN, QUOTED, `\`${IN_CODE}\``].map(
      (text) => ({ text, sub: [] as string[] }),
    ),
  },
};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const e of ENGINES) browsers[e] = await launchBrowser(pw[e]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

const skip = () => !browsers.chromium || !browsers.webkit;

async function open(
  e: Engine,
  viewport: { width: number; height: number },
  from: string,
  entry: object = ENTRY,
): Promise<Page> {
  const ctx = await browsers[e]!.newContext({
    viewport,
    reducedMotion: "reduce",
  });
  await ctx.route(/\/api\/changelog(\?|$)/, (r) =>
    r.fulfill({ json: [entry] }),
  );
  const p = await ctx.newPage();
  reports.set(p, watchPage(p, s!.base));
  await signInPage(p, s!.stateDir, s!.base, from);
  if (from === "/settings") {
    await p.waitForSelector("dialog#dn-settings[open]");
    await settledPane(p);
    await p.click('dialog#dn-settings button[data-dk="close"]');
    await p.waitForSelector("dialog#dn-settings[open]", { state: "detached" });
  }
  await p.waitForFunction("typeof window.openChangelog === 'function'");
  await p.evaluate("window.DenUI.whatsNew.load().then(window.openChangelog)");
  await p.waitForSelector("dialog#cl-overlay[open] #cl-body li");
  return p;
}

describe("issue 3515: a link in a release note", () => {
  it.each(CASES)(
    "%s at %i: only paths inside Den become links, the rest stays as written",
    async (e, _w, viewport) => {
      if (skip()) return;
      const p = await open(e, viewport, "/");
      const body = "dialog#cl-overlay[open] #cl-body";
      expect(
        await p.$$eval(`${body} a`, (as) =>
          as.map((a) => [a.textContent, a.getAttribute("href")]),
        ),
      ).toEqual([
        ["Skills from Hub", TARGET],
        ["w", "/settings#appearance"],
        ["f", '/x"onmouseover="y'],
      ]);
      expect(
        await p.$$eval(`${body} li`, (li) => li.map((x) => x.textContent)),
      ).toEqual(["Skills from Hub", "w (/elsewhere)", ...PLAIN, "f", IN_CODE]);
      expect(await p.$$(`${body} img, ${body} a[onmouseover]`)).toEqual([]);
      await p.context().close();
    },
    60_000,
  );

  it.each(
    CASES.flatMap(([e, w, v]) =>
      ["/", "/settings"].map((from) => [e, w, from, v] as const),
    ),
  )(
    "%s at %i from %s: following it lands on the setting",
    async (e, _w, from, viewport) => {
      if (skip()) return;
      const p = await open(e, viewport, from);
      const went: string[] = [];
      p.on("framenavigated", (f) => {
        const at = new URL(f.url());
        if (f === p.mainFrame()) went.push(`${at.pathname}${at.hash}`);
      });
      await p.click(`dialog#cl-overlay a[href="${TARGET}"]`);
      const row =
        'dialog[open] [data-entry="agents.hub_skills"], dialog[open] [data-entry^="agents.hub_skills|"]';
      try {
        await p.waitForSelector(row);
        await p.waitForFunction(
          (sel) =>
            document.querySelector(sel)?.contains(document.activeElement) &&
            !document.querySelector("dialog#cl-overlay[open]"),
          row,
        );
      } catch (err) {
        const from3515 = from === "/" ? "home" : "settings";
        await reports.get(p)!(`whats-new-3515-${e}-${_w}-${from3515}`, SHOTS);
        throw err;
      }
      expect(went).toContain(TARGET);
      await p.context().close();
    },
    60_000,
  );

  it.each(CASES)(
    "%s at %i: following a link to the same page closes the pop-up",
    async (e, _w, viewport) => {
      if (skip()) return;
      const p = await open(e, viewport, "/", {
        ...ENTRY,
        sections: { Fixed: [{ text: "[h](/?ws=north#seen)", sub: [] }] },
      });
      await p.waitForFunction("location.search === '?ws=north'");
      await p.evaluate("window.__same = true");
      await p.click('dialog#cl-overlay a[href="/?ws=north#seen"]');
      await p.waitForSelector("dialog#cl-overlay[open]", {
        state: "detached",
        timeout: 5_000,
      });
      expect(await p.evaluate("[window.__same, location.hash]")).toEqual([
        true,
        "#seen",
      ]);
      await p.context().close();
    },
    60_000,
  );
});
