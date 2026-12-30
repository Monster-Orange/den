import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { failedBell } from "../../../src/outbox/bell.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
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

const MESSAGES: Record<string, unknown> = {
  builder: { waiting: 1, failed: { n: 1, reason: "expired" } },
  reviewer: { unconfirmed: true },
  tester: { waiting: 1 },
};
const RUNNING = ["builder", "reviewer", "planner"];
const FIRST_WORDS =
  "Review is approved, please merge when green and tell me the commit you merged, then close the issue";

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
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  for (const id of RUNNING) {
    const info = await host.start({
      name: `acme-north:${id}`,
      cwd: s.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    s.seed({
      id,
      persona: id,
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-north:${id}`,
    });
  }
  s.seed({
    id: "tester",
    persona: "tester",
    workspace: "north",
    session: { backend: "den-pty", id: "gone" },
    sessionName: "acme-north:tester",
  });
  host.close();
  failedBell(
    "builder",
    {
      id: "m1",
      text: FIRST_WORDS,
      sender: { kind: "person" },
      state: "failed",
      reason: "expired",
      handovers: 0,
      createdAt: 1,
    },
    {
      store: new NotificationStore(s.stateDir),
      recOf: () => ({ displayName: "builder", workspace: "north" }) as never,
    },
  );
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(
  width: number,
  scheme: "light" | "dark",
  lang: string,
): Promise<Page> {
  await s!.settings({ language: lang });
  const ctx = await browser!.newContext({
    viewport: { width, height: 844 },
    colorScheme: scheme,
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    for (const k of ["den-changelog-seen", "acme-changelog-seen"])
      globalThis.localStorage?.setItem(k, v);
  }, latest);
  const p = await ctx.newPage();
  await p.route("**/api/sessions*", async (r) => {
    const res = await r.fetch();
    const body = (await res.json()) as {
      sessions: { agent?: string; messages?: unknown }[];
    };
    for (const x of body.sessions)
      if (x.agent && MESSAGES[x.agent]) x.messages = MESSAGES[x.agent];
    await r.fulfill({ response: res, json: body });
  });
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForSelector('[data-msg="waiting"]', { timeout: 20_000 });
  return p;
}

const shot = async (p: Page, name: string): Promise<void> => {
  const dir = process.env.DEN_2886_SHOTS;
  if (dir) await p.screenshot({ path: path.join(dir, `${name}.png`) });
};

const CASES: [number, "light" | "dark", string][] = [
  [1280, "light", "en"],
  [1280, "dark", "en"],
  [390, "light", "en"],
  [390, "dark", "en"],
  [390, "light", "es"],
  [390, "dark", "ja"],
];

describe.each(CASES)(
  "messages on the agent's row and in the bell (issue 2886): %i px, %s, %s",
  (width, scheme, lang) => {
    it("each row says only what needs saying, inside the row", async () => {
      if (!browser) return;
      const p = await open(width, scheme, lang);
      await shot(p, `rows-${lang}-${scheme}-${width}`);
      const rows = await p.evaluate(() =>
        Object.fromEntries(
          ["builder", "reviewer", "tester", "planner"].map((id) => {
            const row = document.querySelector(`#agl [data-agent="${id}"]`);
            const box = row?.getBoundingClientRect();
            return [
              id,
              [...(row?.querySelectorAll<HTMLElement>("[data-msg]") ?? [])].map(
                (el) => ({
                  code: el.dataset.msg,
                  inside:
                    el.getBoundingClientRect().right <= box!.right + 0.5 &&
                    el.scrollWidth <= el.clientWidth + 1,
                }),
              ),
            ];
          }),
        ),
      );
      const line = (code: string) => ({ code, inside: true });
      expect(rows).toEqual({
        builder: [line("failed"), line("waiting")],
        reviewer: [line("unconfirmed")],
        tester: [line("waiting")],
        planner: [],
      });
      const stopped = p.locator(
        '#agl [data-agent="tester"] [data-msg="waiting"]',
      );
      await stopped.scrollIntoViewIfNeeded();
      expect(
        await stopped.evaluate((el) => {
          const box = document.getElementById("agl")!.getBoundingClientRect();
          const line = el.getBoundingClientRect();
          return line.top >= box.top && line.bottom <= box.bottom;
        }),
      ).toBe(true);
      await shot(p, `rows-end-${lang}-${scheme}-${width}`);
      await p.context().close();
    }, 60_000);

    it("the bell names the failed message and what to do, and opens the agent", async () => {
      if (!browser) return;
      const p = await open(width, scheme, lang);
      await p.click("#den-bell");
      const why = p.locator('#den-bell-pop [data-msg-why="expired"]');
      await why.waitFor();
      await shot(p, `bell-${lang}-${scheme}-${width}`);
      const preview = await p
        .locator("#den-bell-pop [data-msg-preview]")
        .evaluate((el) => ({
          lines: Math.round(
            el.getBoundingClientRect().height /
              parseFloat(getComputedStyle(el).lineHeight),
          ),
          said: el.textContent ?? "",
        }));
      expect(preview.lines).toBeLessThanOrEqual(2);
      expect(preview.said).toContain(FIRST_WORDS);
      const href = await p
        .locator('#den-bell-pop [data-kind="waiting"][data-id]', {
          has: p.locator('[data-msg-why="expired"]'),
        })
        .locator('a[data-bell="open"]')
        .getAttribute("href");
      expect(href).toBe("/agents?project=north&agent=builder");
      const go = p.locator('#den-bell-pop a[data-bell="open"] [data-msg-open]');
      expect(
        await go.evaluate((el) => getComputedStyle(el).textDecorationLine),
      ).toBe("underline");
      expect(await go.textContent()).toContain("builder");
      await p.context().close();
    }, 60_000);
  },
);
