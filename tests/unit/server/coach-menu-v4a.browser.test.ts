import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
let latest = "";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(
  width: number,
  scheme: "light" | "dark",
  worth: string[],
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: width === 390 ? 844 : 800 },
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      globalThis.localStorage?.setItem(k, v);
  }, latest);
  const p = await ctx.newPage();
  await p.route("**/api/coach/worth", (r) =>
    r.fulfill({
      contentType: "application/json",
      json: { ok: true, on: true, ranAt: "x", worth },
    }),
  );
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  return p;
}

const coachLabel = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll('[data-nav="coach"]')].map((e) =>
      e.getAttribute("aria-label"),
    ),
  );

describe("Coach v4, the menu: Den agent and Coach", () => {
  it("both entries are in the menu, in order after Agents, and Coach shows its unseen count", async () => {
    if (!browser) return;
    const p = await open(1280, "light", ["a", "b", "c"]);
    await p.waitForSelector('[data-nav="coach"]');
    const order = await p.evaluate(() =>
      [...document.querySelectorAll(".den-rail [data-nav]")].map(
        (e) => (e as HTMLElement).dataset.nav,
      ),
    );
    const i = order.indexOf("agents");
    expect(order.slice(i, i + 3)).toEqual(["agents", "server-agent", "coach"]);
    await p.waitForFunction(() =>
      /3/.test(
        document
          .querySelector('[data-nav="coach"]')
          ?.getAttribute("aria-label") ?? "",
      ),
    );
    expect(String((await coachLabel(p))[0] ?? "")).toMatch(/3/);
    await p.context().close();
  }, 60_000);

  it("no findings worth doing: no count", async () => {
    if (!browser) return;
    const p = await open(1280, "light", []);
    await p.waitForSelector('[data-nav="coach"]');
    await p.waitForTimeout(3500);
    expect(String((await coachLabel(p))[0] ?? "")).not.toMatch(/\d/);
    await p.context().close();
  }, 60_000);

  it("pictures", async () => {
    const shots = process.env.DEN_COACH_A_SHOTS;
    if (!browser || !shots) return;
    for (const scheme of ["light", "dark"] as const)
      for (const w of [1280, 390]) {
        const p = await open(w, scheme, ["a", "b", "c"]);
        await p.waitForFunction(() =>
          /3/.test(
            document
              .querySelector('[data-nav="coach"]')
              ?.getAttribute("aria-label") ?? "",
          ),
        );
        if (w === 390) {
          await p
            .getByRole("button", { name: /menu|navigation/i })
            .first()
            .click();
          await p.waitForTimeout(400);
        }
        await p.screenshot({
          path: path.join(shots, `real-menu-${w}-${scheme}.png`),
        });
        await p.context().close();
      }
  }, 120_000);
});
