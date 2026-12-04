import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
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
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

const BACK = { id: "proj_back1", slug: "back-office", name: "Back office" };
const BLOG = { id: "proj_blog2", slug: "blog", name: "Blog" };
const KEY = "agents.hub_link_all";
const ROW = `dialog[open] [data-entry="${KEY}"]`;
const ROWS = `dialog[open] :is([data-entry="${KEY}"], [data-entry^="${KEY}|"])`;
const GROUP = (project: string) =>
  `dialog[open] form[data-entry="${KEY}|${project}"]`;

async function page(
  answer?: (method: string, body: unknown) => unknown,
  language?: string,
): Promise<{ p: Page; posts: unknown[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 375, height: 900 },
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
  const net: string[] = [];
  const t0 = Date.now();
  p.on("requestfailed", (r) =>
    net.push(
      `${Date.now() - t0}ms ✗ ${r.method()} ${new URL(r.url()).pathname} ${r.failure()?.errorText ?? ""}`,
    ),
  );
  p.on("response", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/"))
      net.push(
        `${Date.now() - t0}ms ${r.status()} ${r.request().method()} ${u.pathname}`,
      );
  });
  const posts: unknown[] = [];
  if (answer)
    await p.route("**/api/hub/link-suggestions", (r) => {
      const body = r.request().postDataJSON() as unknown;
      if (r.request().method() === "POST") posts.push(body);
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify(answer(r.request().method(), body)),
      });
    });
  if (language) {
    await signInPage(p, s!.stateDir, s!.base, "/");
    await p.evaluate(
      (l) =>
        (
          window as unknown as {
            denShell: {
              api: (m: string, u: string, b: unknown) => Promise<unknown>;
            };
          }
        ).denShell.api("POST", "/api/settings", { language: l }),
      language,
    );
  } else await signInPage(p, s!.stateDir, s!.base, "/");
  try {
    await openSettingRow(p, s!.base, KEY);
  } catch (e) {
    const row = await p
      .$eval(ROW, (el) => el.outerHTML.slice(0, 600))
      .catch(() => "(no row)");
    throw new Error(
      `${(e as Error).message}\nrow: ${row}\napi: ${net.join(" | ")}\npage errors: ${errors.join(" | ")}`,
    );
  }
  return { p, posts };
}

const rowText = (p: Page) =>
  p.$$eval(ROWS, (els) =>
    els
      .filter(
        (el) =>
          !el.parentElement?.closest('[data-entry^="agents.hub_link_all"]'),
      )
      .map((el) => el.textContent ?? "")
      .join(" "),
  );
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const SOUTH = { id: "proj_south3", slug: "south-studio", name: "South Studio" };

const suggestions = () => ({
  ok: true,
  connected: true,
  projects: [
    {
      project: "north",
      hub: null,
      suggestion: null,
      reason: "repos",
      unclear: [
        { ...BACK, why: "repo" },
        { ...SOUTH, why: "repo" },
      ],
    },
    {
      project: "south",
      hub: null,
      suggestion: null,
      reason: "split",
      unclear: [
        { ...BLOG, why: "repo" },
        { ...SOUTH, why: "name" },
      ],
    },
    { project: "east", hub: BLOG, suggestion: null },
  ],
});

describe("Settings › Agents › Unclear matches (#68, issue 167)", () => {
  it("not connected (the real server): says so and where to connect", async () => {
    if (skip()) return;
    const { p } = await page();
    const state = (await p
      .locator(`${ROW} a[href="/settings#agents.hub"]`)
      .count())
      ? "offline"
      : "connected";
    expect(state === "offline" ? state : `${state}: ${await rowText(p)}`).toBe(
      "offline",
    );
    expect(await rowText(p)).toContain("isn't connected to Hub yet");
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);

  it("a group per unclear project; its Link waits for a pick, then sends that pair", async () => {
    if (skip()) return;
    let done = false;
    const { p, posts } = await page((method) => {
      if (method === "POST") {
        done = true;
        return {
          ok: true,
          linked: [{ project: "north", hub: BACK }],
          skipped: [],
        };
      }
      const b = suggestions();
      if (done)
        b.projects[0] = {
          project: "north",
          hub: BACK,
          suggestion: null,
        } as never;
      return b;
    });
    const text = await rowText(p);
    expect(text).toContain("Unclear matches");
    expect(text).toContain("Two Hub projects share its repos");
    expect(text).toContain(
      "Its repos match one Hub project; its name matches another",
    );
    expect(text).toContain("Nothing is filed for this project yet.");
    expect(text).not.toContain("east");
    expect(posts).toEqual([]);
    const link = p.locator(`${GROUP("north")} button[type="submit"]`);
    expect(await link.isDisabled()).toBe(true);
    await p.check(`${GROUP("north")} input[type="radio"][value="${BACK.id}"]`);
    expect(await link.isDisabled()).toBe(false);
    expect(
      await p.locator(`${GROUP("south")} button[type="submit"]`).isDisabled(),
    ).toBe(true);
    const h = await p.$eval(
      `${GROUP("north")} label:has(input[type="radio"])`,
      (el) => el.getBoundingClientRect().height,
    );
    expect(h).toBeGreaterThanOrEqual(40);
    await link.click();
    await p.waitForSelector(GROUP("north"), { state: "detached" });
    expect(posts).toEqual([{ links: [{ project: "north", hub: BACK.id }] }]);
    expect(await rowText(p)).toContain("Linked 1 project.");
    expect(await p.$(GROUP("north"))).toBeNull();
    expect(await fits(p)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("one result line: linked, then the one that failed and what to do", async () => {
    if (skip()) return;
    const { p } = await page((method) =>
      method === "POST"
        ? {
            ok: true,
            linked: [{ project: "south", hub: BLOG }],
            skipped: [{ project: "north", code: "offline", why: "x" }],
          }
        : suggestions(),
    );
    const text = await rowText(p);
    expect(text).toContain("Linking ties a project to its Hub project");
    await p.check(`${GROUP("north")} input[type="radio"] >> nth=0`);
    await p.click(`${GROUP("north")} button[type="submit"]`);
    await p.waitForFunction(
      (sel) => /north/.test(document.querySelector(sel)?.textContent ?? ""),
      `${ROW} [role="status"]`,
    );
    expect(await p.textContent(`${ROW} [role="status"]`)).toContain(
      "Linked 1 project. 1 couldn't be linked: north. Try again.",
    );
    await p.context().close();
  }, 60_000);

  it("nothing unclear: the empty line", async () => {
    if (skip()) return;
    const { p } = await page(() => ({
      ok: true,
      connected: true,
      projects: [{ project: "east", hub: BLOG, suggestion: null }],
    }));
    expect(await rowText(p)).toContain("Every match is clear.");
    expect(await p.$(`${ROWS} fieldset`)).toBeNull();
    expect(await p.$(`dialog[open] form[data-entry^="${KEY}|"]`)).toBeNull();
    await p.context().close();
  }, 60_000);

  it("nothing unclear, some not linked yet: never says all are linked (a 0.4.50-dev.3 gate)", async () => {
    if (skip()) return;
    const { p } = await page(() => ({
      ok: true,
      connected: true,
      projects: [
        { project: "east", hub: BLOG, suggestion: null },
        { project: "north", hub: null, suggestion: BACK },
      ],
    }));
    const text = await rowText(p);
    expect(text).not.toContain("All your projects are linked");
    expect(text).toContain("Every match is clear.");
    expect(await p.$(`dialog[open] [data-hubla-clear="north"]`)).not.toBeNull();
    await p.context().close();
  }, 60_000);

  it("a pick that fails says so and to try again, in Japanese", async () => {
    if (skip()) return;
    try {
      const { p } = await page(
        (method) =>
          method === "POST"
            ? {
                ok: true,
                linked: [],
                skipped: [
                  {
                    project: "north",
                    code: "stale",
                    why: "not Hub's suggestion for it",
                  },
                ],
              }
            : suggestions(),
        "ja",
      );
      expect(await rowText(p)).toContain("判断できない候補");
      await p.check(`${GROUP("north")} input[type="radio"] >> nth=0`);
      await p.click(`${GROUP("north")} button[type="submit"]`);
      await p.waitForFunction(
        (sel) => /north/.test(document.querySelector(sel)?.textContent ?? ""),
        `${ROW} [role="status"]`,
      );
      const t = await rowText(p);
      expect(t).toContain(
        "north をリンクできませんでした。もう一度お試しください。",
      );
      expect(t).not.toContain("not Hub's suggestion");
      await p.context().close();
    } finally {
      await fetch(`${s!.base}/api/settings`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: null }),
      }).catch(() => null);
    }
  }, 60_000);
});
