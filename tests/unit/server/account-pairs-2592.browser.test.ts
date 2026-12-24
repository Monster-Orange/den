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

const agent = (id: string) => ({
  href: `/agents?project=north&agent=${id}`,
  label: id,
});
const ana = agent("ana");
const bo = agent("bo");
const links = [ana, bo, agent("cy")];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: "agents:\n  trust_check_seconds: 3600\n",
  });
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
  const [top] = (await (await fetch(`${s!.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  const latest = top?.version ?? "";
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

const firstPairChoice = async () =>
  (
    (await s!.settingsGet()).agents_account_pairs as {
      from: number;
      choice: string;
    }[]
  ).find((x) => x.from === 1)?.choice;

const CELLS: [number, boolean][] = [
  [1280, false],
  [1280, true],
  [390, false],
  [390, true],
];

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
      const allow = p.locator(choice("1-2", "allow"));
      await allow.waitFor({ state: "attached", timeout: 20_000 });
      expect(await p.locator(choice("2-1", "ask")).isChecked()).toBe(true);
      await shot(p, `pairs-first-${id}`);
      await allow.locator("xpath=..").scrollIntoViewIfNeeded();
      await shot(p, `pairs-${id}`);
      await allow.locator("xpath=..").click();
      expect(await firstPairChoice()).toBe("ask");
      await shot(p, `changed-${id}`);
      await p.click("[data-dn-foot='save']");
      await until(
        "the save",
        async () => (await firstPairChoice()) === "allow",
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
        const at = new Date();
        const st = new NotificationStore(s!.stateDir, () => at);
        st.remove(() => true);
        st.add({
          kind: "waiting",
          subject: "record:agents-account-dialog-1-2",
          scope: "workspace/den-server",
          text: "3 agents stopped",
          msg: { key: "bell.m.accountPair", vars: { n: 3, from: 1, to: 2 } },
          pair: { from: 1, to: 2 },
          link: ana.href,
          links,
        });
        st.add({
          kind: "waiting",
          subject: "record:agents-account-dialog-still",
          scope: "workspace/den-server",
          text: "1 agent is still stopped",
          msg: { key: "bell.m.accountStill", vars: { n: 1 } },
          link: bo.href,
          links: [bo],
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
      const read = () =>
        p.evaluate((href: string) => {
          const all = (q: string) => [...document.querySelectorAll(q)];
          const note = document.querySelector(
            `[data-bell="open"][href="${href}"]`,
          );
          const row = note?.closest("[data-read]");
          const bottom = note?.getBoundingClientRect().bottom;
          return {
            named: all('[data-bell="open-one"]').map((x) =>
              x.getAttribute("href"),
            ),
            note: bottom,
            under: [...(row?.querySelectorAll('[data-bell="open-one"]') ?? [])]
              .filter((x) => x.getBoundingClientRect().y >= bottom! - 1)
              .map((x) => x.getAttribute("href")),
            answers: row?.querySelectorAll('[data-bell="account-pair"]').length,
            pair: all('[data-bell="account-pair"][data-choice="allow"]').length,
          };
        }, bo.href);
      let seen = await read();
      await until(
        "both notes on screen",
        async () => {
          await bellRow();
          seen = await read();
          return seen.note !== undefined && seen.pair === 1;
        },
        { timeout: 45_000, every: 100 },
      );
      expect(seen.named).toEqual(
        expect.arrayContaining(links.map((l) => l.href)),
      );
      expect(seen.named).toHaveLength(links.length + 1);
      expect(seen.under).toEqual([bo.href]);
      expect(seen.answers).toBe(0);
      await until(
        "the settings link",
        async () => {
          await bellRow();
          return p
            .click('a[href="/settings#agents.account_pairs"]', {
              timeout: 3000,
            })
            .then(() => true)
            .catch(() => false);
        },
        { timeout: 45_000, every: 100 },
      );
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
        async () => (await firstPairChoice()) === "allow",
        { timeout: 20_000, every: 200 },
      );
      await allow.waitFor({ state: "detached", timeout: 20_000 });
      await p.context().close();
    },
    90_000,
  );
});
