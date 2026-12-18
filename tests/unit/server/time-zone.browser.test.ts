import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, BrowserType, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow, pressFooterSave } from "./helpers/settings-popup.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const day = new Date();
day.setUTCHours(5, 30, 0, 0);
const AT = new Date(day.getTime() - 3 * 86_400_000).toISOString();
const dateIn = (zone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    month: "short",
    day: "numeric",
    ...(new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
    }).format(new Date(AT)) ===
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
    }).format(new Date())
      ? {}
      : { year: "numeric" }),
  }).format(new Date(AT));
const LA = dateIn("America/Los_Angeles");
const TOKYO = dateIn("Asia/Tokyo");

let s: AgentsPageServer | null = null;
let latest = "";
const browsers: Partial<Record<"chromium" | "webkit", Browser>> = {};
const errors: string[] = [];

async function connect(type: BrowserType): Promise<Browser> {
  return launchBrowser(type);
}

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browsers.chromium = await connect(pw.chromium);
    browsers.webkit = await connect(pw.webkit);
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
  s.seed({
    id: "tzbot",
    persona: "reviewer",
    workspace: "north",
    stoppedAt: AT,
  });
  new NotificationStore(s.stateDir, () => new Date(AT)).add({
    kind: "waiting",
    subject: "agent:tzbell",
    scope: "workspace/north",
    text: "Tzbell is waiting for you",
  });
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

async function open(
  b: Browser,
  route: string,
  zone = "America/Los_Angeles",
): Promise<Page> {
  const ctx = await b.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    timezoneId: zone,
    locale: "en-US",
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
  await signInPage(p, s!.stateDir, s!.base, route);
  await p.waitForFunction(() => !!(window as { denShell?: unknown }).denShell);
  return p;
}

async function bellTime(p: Page) {
  if (await p.isHidden("#den-bell-pop")) await p.click("#den-bell");
  await p.waitForSelector("#den-bell-pop:not([hidden])");
  const t = p
    .locator("#den-bell-pop .den-bell-row")
    .filter({ hasText: "Tzbell" })
    .first()
    .locator("time");
  await t.waitFor();
  return t;
}

for (const name of ["chromium", "webkit"] as const) {
  describe(`issue 206 in ${name}: the person's own zone`, () => {
    it("Agents page and bell: the Los Angeles date; Settings › Tokyo redraws in place", async () => {
      const b = browsers[name];
      if (!b) return;
      expect(LA).not.toBe(TOKYO);
      const p = await open(b, "/agents?ws=north");
      await p.waitForSelector("#agl:not([aria-busy]) .agr", {
        state: "attached",
        timeout: 20_000,
      });
      const when = p.locator('#agl .agst[data-agent="tzbot"] .when time');
      await when.waitFor({ state: "attached" });
      expect(await when.getAttribute("datetime")).toBe(AT);
      expect((await when.textContent())?.trim()).toBe(LA);
      expect(await when.getAttribute("title")).toMatch(/Pacific/);

      const bell = await bellTime(p);
      expect(await bell.getAttribute("datetime")).toBe(AT);
      expect((await bell.textContent())?.trim()).toBe(LA);
      expect(await bell.getAttribute("title")).toMatch(/Pacific/);

      const pick = (await openSettingRow(p, s!.base, "time_zone")).getByRole(
        "combobox",
        { name: "Time zone" },
      );
      await p.waitForFunction(
        () => !!(window as { denShell?: unknown }).denShell,
      );
      await pick.waitFor();
      expect(await pick.inputValue()).toBe("");
      expect(await pick.locator("option").first().textContent()).toContain(
        "America/Los_Angeles",
      );
      await p.keyboard.press("Escape");
      await p.waitForFunction(() => !document.querySelector("dialog[open]"));
      const bell2 = await bellTime(p);
      expect((await bell2.textContent())?.trim()).toBe(LA);
      await p.evaluate(() => {
        (window as { tzMark?: number }).tzMark = 1;
      });
      await p.click("#den-ident");
      await p.click('dialog[open] a[data-pane="appearance"]');
      await pick.waitFor();
      try {
        await pick.selectOption("Asia/Tokyo");
        await pressFooterSave(p);
        await p.waitForFunction(
          () => document.documentElement.dataset.denTz === "Asia/Tokyo",
        );
        await p.keyboard.press("Escape");
        await p.waitForFunction(() => !document.querySelector("dialog[open]"));
        await bellTime(p);
        await p.waitForFunction(
          (want) =>
            [...document.querySelectorAll("#den-bell-pop .den-bell-row")]
              .find((r) => r.textContent?.includes("Tzbell"))
              ?.querySelector("time")
              ?.getAttribute("title")
              ?.includes("Japan") === true &&
            [...document.querySelectorAll("#den-bell-pop .den-bell-row")]
              .find((r) => r.textContent?.includes("Tzbell"))
              ?.querySelector("time")
              ?.textContent?.trim() === want,
          TOKYO,
          { timeout: 10_000 },
        );
        expect(
          await p.evaluate(() => (window as { tzMark?: number }).tzMark),
        ).toBe(1);
        expect((await s!.settingsGet()).time_zone).toBe("Asia/Tokyo");

        const q = await open(b, "/agents?ws=north");
        expect(
          await q.evaluate(() =>
            document.documentElement.getAttribute("data-den-tz"),
          ),
        ).toBe("Asia/Tokyo");
        const w2 = q.locator('#agl .agst[data-agent="tzbot"] .when time');
        await w2.waitFor({ state: "attached", timeout: 20_000 });
        expect((await w2.textContent())?.trim()).toBe(TOKYO);
        expect(await w2.getAttribute("title")).toMatch(/Japan/);
        await q.context().close();
      } finally {
        await s!.settings({ time_zone: null });
      }
      await p.context().close();
    }, 120_000);
  });
}

describe("issue 206: no page shows a UTC stamp", () => {
  const PAGES = [
    "/",
    "/agents?ws=north",
    "/services",
    "/environments",
    "/release",
    "/logs",
    "/settings",
    "/server-agent",
    "/edge",
  ];
  it("main pages, seeded: no ISO-8601 stamp or UTC in the text", async () => {
    const b = browsers.chromium;
    if (!b) return;
    const found: string[] = [];
    for (const route of PAGES) {
      const p = await open(b, route);
      await p.waitForLoadState("networkidle").catch(() => undefined);
      await bellTime(p).catch(() => undefined);
      const text = await p.evaluate(() => {
        const out: string[] = [];
        const walk = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_TEXT,
        );
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (n.parentElement?.closest("select, script, style, template"))
            continue;
          out.push(n.textContent ?? "");
        }
        return out.join("\n");
      });
      for (const m of text.matchAll(
        /\b\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?\b|\bUTC\b/g,
      ))
        found.push(
          `${route}: …${text.slice(Math.max(0, m.index! - 40), m.index! + 40)}…`,
        );
      await p.context().close();
    }
    expect(found).toEqual([]);
  }, 300_000);
});
