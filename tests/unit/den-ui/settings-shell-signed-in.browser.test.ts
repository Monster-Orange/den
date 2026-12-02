import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { pageImport } from "../server/helpers/page-import.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const DEN_BODY_PANES_PENDING_PERSONAS_HOOK = ["agents"];
const PROJECT = "north";
const FAILED = "Couldn't load this setting";
const WIDTHS = [
  [1280, 900],
  [390, 844],
] as const;
const LEVELS = [
  {
    name: `This Den (allows ${JSON.stringify(DEN_BODY_PANES_PENDING_PERSONAS_HOOK)}: agents.personas waits on another branch's hook)`,
    url: "/?settings=general",
    project: false,
    allowed: DEN_BODY_PANES_PENDING_PERSONAS_HOOK,
  },
  {
    name: "All projects",
    url: "/?settings=projects",
    project: false,
    allowed: [] as string[],
  },
  {
    name: `a project (${PROJECT})`,
    url: `/?settings=general&project=${PROJECT}`,
    project: true,
    allowed: [] as string[],
  },
];

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
}, 90_000);

interface Seen {
  pane: string;
  bodyPanes: string[];
  failed: string[];
}

async function settled(p: Page): Promise<void> {
  await p.waitForFunction(
    () => {
      const d = document.querySelector("dialog.dn[open]");
      const b = d?.querySelector(".dn-pane:not([hidden]) .dn-pane-body");
      return (
        !!b &&
        !b.hasAttribute("data-dn-load") &&
        !b.hasAttribute("data-dn-lazy") &&
        b.children.length > 0
      );
    },
    undefined,
    { timeout: 20_000 },
  );
  let last = "";
  for (let i = 0; i < 40; i++) {
    const now = await p.evaluate(
      () =>
        document.querySelector("dialog.dn[open] .dn-pane:not([hidden])")
          ?.innerHTML ?? "",
    );
    if (now === last) return;
    last = now;
    await p.waitForTimeout(250);
  }
}

const look = (p: Page): Promise<Seen> =>
  p.evaluate(`(async () => {
    const m = await ${pageImport("/kit/settings-shell.js")};
    const d = document.querySelector("dialog.dn[open]");
    const pane = d.querySelector(".dn-pane:not([hidden])");
    const failed = [...(pane ? pane.querySelectorAll("[data-entry]") : [])]
      .filter((r) => (r.textContent || "").includes(${JSON.stringify(FAILED)}))
      .map((r) => r.dataset.entry + ": " + (r.textContent || "").trim());
    return {
      pane: pane ? pane.dataset.pane || "" : "",
      bodyPanes: m.assertSettingsShell(d).bodyPanes,
      failed,
    };
  })()`) as Promise<Seen>;

async function links(b: Browser, url: string, project: boolean) {
  const ctx = await b.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  try {
    const p = await ctx.newPage();
    await signInPage(p, s!.stateDir, s!.base, url);
    await settled(p);
    return await p.evaluate(
      (pj) =>
        [
          ...document.querySelectorAll<HTMLAnchorElement>(
            `dialog.dn[open] .dn-tree a.dn-row[href*="settings="]${pj ? '[href*="project="]' : ""}`,
          ),
        ].map((a) => a.getAttribute("href")!),
      project,
    );
  } finally {
    await ctx.close();
  }
}

for (const level of LEVELS)
  describe(`Settings, signed in, ${level.name}`, () => {
    for (const [width, height] of WIDTHS)
      it(`draws every pane on the kit at ${width}`, async () => {
        if (!browser || !s) return;
        const hrefs = await links(browser, level.url, level.project);
        expect(hrefs.length).toBeGreaterThan(1);
        const ctx = await browser.newContext({
          viewport: { width, height },
          reducedMotion: "reduce",
        });
        const errors: string[] = [];
        const seen: Record<string, Seen> = {};
        try {
          const p = await ctx.newPage();
          p.on("pageerror", (e) => errors.push(e.message));
          let first = true;
          for (const href of hrefs) {
            if (first) await signInPage(p, s.stateDir, s.base, href);
            else await p.goto(new URL(href, s.base).href);
            first = false;
            await settled(p);
            seen[href] = await look(p);
          }
        } finally {
          await ctx.close();
        }
        expect(
          Object.fromEntries(
            Object.entries(seen).map(([h, x]) => [
              h,
              x.bodyPanes.filter((b) => !level.allowed.includes(b)),
            ]),
          ),
        ).toEqual(Object.fromEntries(hrefs.map((h) => [h, []])));
        expect(Object.values(seen).flatMap((x) => x.failed)).toEqual([]);
        expect(
          Object.entries(seen)
            .filter(([, x]) => !x.pane)
            .map(([h]) => h),
        ).toEqual([]);
        expect(errors).toEqual([]);
      }, 240_000);
  });
