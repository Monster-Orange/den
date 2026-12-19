import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { seeLogins } from "../../../src/agents/account-pairs.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

const SHOTS = process.env.DEN_SHOTS ?? "";
let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

const links = ["ana", "bo", "cy"].map((id) => ({
  href: `/agents?project=north&agent=${id}`,
  label: id,
}));

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  seeLogins(s.stateDir, "a".repeat(16), "b".repeat(16));
  seeLogins(s.stateDir, "b".repeat(16), "a".repeat(16));
}, 90_000);
afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(url: string, width: number, dark: boolean, lang = "en") {
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    colorScheme: dark ? "dark" : "light",
    reducedMotion: "reduce",
    locale: lang,
  });
  const latest =
    (
      (await (await fetch(`${s!.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
  await ctx.addInitScript((v: string) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      globalThis.localStorage?.setItem(k, v);
  }, latest);
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, url);
  return p;
}

const shot = async (p: Page, name: string) => {
  await p.waitForFunction(
    () =>
      !document.body.innerText.includes("v\u2026") &&
      [...document.images].every((i) => i.complete),
  );
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

const choice = (pair: string, v: string) =>
  `[data-entry="agents.account_pairs|${pair}"] input[value="${v}"], [data-dn-id="agents.account_pairs|${pair}"] input[value="${v}"]`;

const pairs = async () =>
  (await s!.settingsGet()).agents_account_pairs as { choice: string }[];

const CELLS = [
  [1280, false],
  [1280, true],
  [390, false],
  [390, true],
] as const;

describe("issue 2592: login pairs in Settings and the bell", () => {
  it.each(CELLS)(
    "at %i (dark %s) the row lists both pairs and saves with the footer",
    async (width, dark) => {
      if (!browser) return;
      await s!.settings({
        agents_account_pairs: [{ from: 1, to: 2, choice: "ask" }],
      });
      const p = await open("/?settings=agents", width, dark);
      const id = `${width}-${dark ? "dark" : "light"}`;
      const allow = p.locator(choice("1-2", "allow")).first();
      await allow.waitFor({ state: "attached", timeout: 20_000 });
      expect(await p.locator(choice("2-1", "ask")).first().isChecked()).toBe(
        true,
      );
      await shot(p, `pairs-first-${id}`);
      await allow.locator("xpath=..").scrollIntoViewIfNeeded();
      await shot(p, `pairs-${id}`);
      await allow.locator("xpath=..").click();
      expect((await pairs())[0]!.choice).toBe("ask");
      await shot(p, `changed-${id}`);
      await p.click("[data-dn-foot='save']");
      await until(
        "the save",
        async () => (await pairs())[0]!.choice === "allow",
        { timeout: 20_000, every: 200 },
      );
      await p.context().close();
    },
    90_000,
  );

  it.each(CELLS)(
    "at %i (dark %s) the bell has one Allow for every waiting agent",
    async (width, dark) => {
      if (!browser) return;
      await s!.settings({
        agents_account_pairs: [{ from: 1, to: 2, choice: "ask" }],
      });
      const p = await open("/agents", width, dark);
      await p.waitForSelector("#den-bell");
      const allow = p.locator(
        '[data-bell="account-pair"][data-choice="allow"]',
      );
      const seed = () => {
        const st = new NotificationStore(s!.stateDir);
        st.remove(() => true);
        st.add({
          kind: "waiting",
          subject: "record:agents-account-dialog-1-2",
          scope: "workspace/den-server",
          text: "3 agents stopped",
          msg: { key: "bell.m.accountPair", vars: { n: 3, from: 1, to: 2 } },
          pair: { from: 1, to: 2 },
          link: links[0]!.href,
          links,
        });
        st.add({
          kind: "waiting",
          subject: "record:agents-account-dialog-still",
          scope: "workspace/den-server",
          text: "1 agent is still stopped",
          msg: { key: "bell.m.accountStill", vars: { n: 1 } },
          link: links[1]!.href,
          links: [links[1]!],
        });
      };
      const bellRow = () =>
        until(
          "the bell row",
          async () => {
            seed();
            await p.reload();
            await p.click("#den-bell");
            return allow
              .waitFor({ timeout: 3000 })
              .then(() => true)
              .catch(() => false);
          },
          { timeout: 45_000, every: 100 },
        );
      await bellRow();
      await shot(p, `bell-${width}-${dark ? "dark" : "light"}`);
      const named = p.locator(".den-bell-row a.den-bell-one");
      expect(
        await named.evaluateAll((a) => a.map((x) => x.getAttribute("href"))),
      ).toEqual(expect.arrayContaining(links.map((l) => l.href)));
      expect(await named.count()).toBe(links.length + 1);
      const solo = p.locator(".den-bell-row").filter({
        has: p.locator("a.den-bell-one"),
        hasNot: p.locator(".den-bell-acts"),
      });
      const note = await solo.locator("[data-bell=open]").boundingBox();
      const under = await solo.locator("a.den-bell-one").boundingBox();
      expect(under!.y).toBeGreaterThanOrEqual(note!.y + note!.height - 1);
      await p.click("a.den-bell-page");
      const pair = p.locator('[data-entry="agents.account_pairs|1-2"]');
      await pair.waitFor({ timeout: 20_000 });
      await until(
        "the accounts row in view",
        async () => {
          const box = await p
            .locator('[data-entry="agents.account_pairs.about"]')
            .boundingBox();
          return Boolean(box && box.y >= 0 && box.y < 450);
        },
        { timeout: 10_000, every: 200 },
      );
      expect(
        await p
          .locator('[data-entry^="agents.account_pairs|"] [id$="-meta"]')
          .count(),
      ).toBe(0);
      await shot(p, `link-${width}-${dark ? "dark" : "light"}`);
      await p.goto(new URL("/agents", p.url()).href);
      await until(
        "the click",
        async () => {
          await bellRow();
          return allow
            .click({ timeout: 3000 })
            .then(() => true)
            .catch(() => false);
        },
        { timeout: 45_000, every: 100 },
      );
      await until(
        "the answer",
        async () => (await pairs())[0]!.choice === "allow",
        { timeout: 20_000, every: 200 },
      );
      await allow.waitFor({ state: "detached", timeout: 20_000 });
      await p.context().close();
    },
    90_000,
  );
});
