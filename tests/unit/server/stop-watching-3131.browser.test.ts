import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { until } from "../helpers/find.js";
import { asPerson } from "./helpers/as-person.js";
import { denAuth } from "./helpers/den-auth.js";
import { signInPage } from "./helpers/signed-in.js";

type Size = [string, number, number, "light" | "dark"];
const SIZES: Size[] = [
  ["1280-light", 1280, 800, "light"],
  ["1280-dark", 1280, 800, "dark"],
  ["390-light", 390, 800, "light"],
  ["390-dark", 390, 800, "dark"],
];
const SHOTS = process.env.SHOTS_3131_WATCH;
const LATEST = /^## \[([0-9.]+)\]/m.exec(
  fs.readFileSync(path.join(process.cwd(), "CHANGELOG.md"), "utf8"),
)![1]!;
let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let token = "";

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    userYml: "agents:\n  max_concurrent: 20\n",
  });
  const r = await asPerson(s!.stateDir, () =>
    fetch(`${s!.base}/api/workspaces/north/agents`, {
      method: "POST",
      headers: { ...denAuth(s!.stateDir), "content-type": "application/json" },
      body: JSON.stringify({ persona: "planner" }),
    }),
  );
  expect(r.status).toBe(200);
  token = actorTokenOf(s.made.at(-1)!.opts.env) ?? "";
  s.made.at(-1)!.emit("> ");
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

async function asAgent(body: Record<string, unknown>) {
  const r = await fetch(`${s!.base}/api/approvals`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ action: "agent_create", ...body }),
  });
  const reply = (await r.json()) as { state: string; id: string };
  if (!reply.state) console.log(r.status, JSON.stringify(reply));
  return reply;
}
const createArgs = { args: { persona: "planner", project: "north" } };

async function page(width: number, height: number, scheme: "light" | "dark") {
  const ctx = await browser!.newContext({
    viewport: { width, height },
    colorScheme: scheme,
    hasTouch: width < 600,
    isMobile: width < 600,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((latest) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      localStorage.setItem(k, latest);
  }, LATEST);
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base);
  await p.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  return p;
}

const save = (p: Page, body: Record<string, unknown>) =>
  p.evaluate(async (sent) => {
    const csrf = document.cookie.match(/den_csrf=([^;]+)/)?.[1] ?? "";
    const r = await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json", "x-den-csrf": csrf },
      body: sent,
    });
    return r.status;
  }, JSON.stringify(body));

const watched = (p: Page) =>
  p.evaluate(async () => {
    const r = await fetch("/api/settings");
    return ((await r.json()) as { approvals_watch: string[] }).approvals_watch;
  });

const shot = async (p: Page, name: string) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

describe.each(SIZES)(
  "issue 3131 stop watching at %s",
  (size, width, height, scheme) => {
    it("watch, card, Stop watching, and the same write no longer asks", async () => {
      if (skip()) return;
      const p = await page(width, height, scheme);
      await p.goto(`${s!.base}/`);
      expect(
        await save(p, {
          approvals_policy: "notify",
          approvals_writes: { agent_create: null },
          approvals_watch: "persona:planner, repo:other",
        }),
      ).toBe(200);
      const first = (await asAgent(createArgs)) as {
        state: string;
        id: string;
        choices?: string[];
      };
      expect(first.state).toBe("pending");
      expect(first.choices).toEqual(["stop_watching"]);
      await p.waitForSelector("#den-ap-dlg[open]", { timeout: 20_000 });
      await p.waitForSelector('#den-ap-why[data-why="watched"]');
      const covers = p.locator("#den-ap-covers");
      await covers.waitFor();
      expect(await covers.getAttribute("data-watch")).toBe("persona:planner");
      expect(await p.locator("#den-ap-next").count()).toBe(0);
      await shot(p, `${size}-1-card`);
      await p.click("#den-ap-watch");
      const link = p.locator('a[data-settings-row="approvals_watch"]');
      await link.waitFor({ timeout: 20_000 });
      expect(await link.getAttribute("href")).toBe(
        "/?settings=agents.approvals_watch",
      );
      await shot(p, `${size}-2-said`);
      expect(await watched(p)).toEqual(["repo:other"]);
      await until(
        "the first ask to run",
        () =>
          p.evaluate(async (id) => {
            const r = await fetch(`/api/approvals/${id}`);
            return ((await r.json()) as { state?: string }).state === "done";
          }, first.id),
        { timeout: 20_000 },
      );
      expect((await asAgent(createArgs)).state).toBe("done");
      await p.context().close();
    }, 120_000);
  },
);
