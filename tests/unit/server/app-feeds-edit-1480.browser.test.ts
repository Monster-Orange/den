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

const browsers: Partial<Record<"chromium" | "webkit", Browser>> = {};
let s: AgentsPageServer | null = null;
let latest = "";
const errors: string[] = [];

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browsers.chromium = await launchBrowser(pw.chromium);
    browsers.webkit = await launchBrowser(pw.webkit);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const [newest] = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  latest = newest?.version ?? "";
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

const URL_A = "https://chat.example.test/events";
const URL_B = "https://tasks.example.test/events";
const AT = Date.UTC(2026, 10, 24, 18, 30);

interface Sent {
  method: string;
  name: string;
  body: unknown;
}

async function page(
  b: Browser,
): Promise<{ p: Page; sent: Sent[]; slow: { ms: number } }> {
  const ctx = await b.newContext({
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
  const list: Record<string, unknown>[] = [
    {
      name: "chat",
      agent: "planner",
      url: URL_A,
      state: "connected",
      since: AT,
      last_event_at: AT,
      unread: 0,
      problem: null,
    },
  ];
  const sent: Sent[] = [];
  const slow = { ms: 0 };
  await p.route("**/api/workspaces/*/event-feeds**", async (r) => {
    const req = r.request();
    const m = /\/event-feeds(?:\/([^/?]+))?/.exec(req.url());
    const name = m?.[1] ? decodeURIComponent(m[1]) : "";
    if (req.method() !== "GET") {
      const body = req.method() === "POST" ? req.postDataJSON() : undefined;
      sent.push({ method: req.method(), name, body });
      if (slow.ms) await new Promise((res) => setTimeout(res, slow.ms));
      if (req.method() === "DELETE")
        list.splice(
          list.findIndex((x) => x.name === name),
          1,
        );
      else {
        const f = body as { name: string; agent: string; url: string };
        list.push({
          name: f.name,
          agent: f.agent,
          url: f.url,
          state: "connecting",
          since: AT,
          last_event_at: null,
          unread: 0,
          problem: null,
        });
      }
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ ok: true, project: "north", name }),
      });
    }
    return r.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        feeds: list,
        problems: [],
        agents: ["planner", "scout"],
      }),
    });
  });
  await signInPage(p, s!.stateDir, s!.base, "/");
  const row = await openSettingRow(p, s!.base, "workspace.event_feeds", {
    project: "north",
  });
  await row.locator(RMB("chat")).waitFor();
  errors.length = 0;
  return { p, sent, slow };
}

const ROW = 'dialog[open] [data-entry="workspace.event_feeds"]';
const ADD = 'dialog[open] form[data-entry="workspace.event_feeds.add"]';
const RMB = (n: string) =>
  `button[data-dn-action="workspace.event_feeds|remove|${n}"]`;
const RM = (n: string) => `${ROW} ${RMB(n)}`;
const FEED = (n: string) => `${ROW} li:has(${RMB(n)})`;
const names = (p: Page) =>
  p.$$eval(`${ROW} li[data-feed-state] button[data-dn-action]`, (els) =>
    els.map((e) =>
      (e.getAttribute("data-dn-action") ?? "").split("|").slice(2).join("|"),
    ),
  );

describe.each(["chromium", "webkit"] as const)(
  "issue 1480: App event feeds › Add, Remove (%s)",
  (kind) => {
    const b = () => browsers[kind];

    it("shows a feed's last delivery; Add sends the feed, busy in the button, and the row shows it", async () => {
      if (!b()) return;
      const { p, sent, slow } = await page(b()!);
      const none = await p.evaluate(() =>
        (
          window as unknown as { denShell: { t: (k: string) => string } }
        ).denShell.t("feed.noEvents"),
      );
      const last = (name: string) => p.textContent(FEED(name));
      expect(await p.getAttribute(FEED("chat"), "data-feed-state")).toBe(
        "connected",
      );
      expect(await last("chat")).not.toContain(none);
      expect(
        await p.$$eval(`${ADD} select[name="agent"] option`, (els) =>
          els.map((e) => (e as HTMLOptionElement).value),
        ),
      ).toEqual(["planner", "scout"]);
      await p.fill(`${ADD} input[name="name"]`, "tasks");
      await p.selectOption(`${ADD} select[name="agent"]`, "scout");
      await p.fill(`${ADD} input[name="url"]`, URL_B);
      await p.fill(`${ADD} input[name="bearer"]`, "tasks_feed_token");
      slow.ms = 1500;
      await p.click(`${ADD} button[type="submit"]`);
      await p.waitForFunction(
        (sel) =>
          document
            .querySelector(`${sel} button[type="submit"]`)
            ?.getAttribute("aria-busy") === "true",
        ADD,
      );
      await p.waitForSelector(FEED("tasks"));
      expect(sent).toEqual([
        {
          method: "POST",
          name: "",
          body: {
            name: "tasks",
            agent: "scout",
            url: URL_B,
            bearer: "tasks_feed_token",
          },
        },
      ]);
      expect(await names(p)).toEqual(["chat", "tasks"]);
      expect(await last("tasks")).toContain(none);
      expect(await p.textContent(ROW)).not.toContain("tasks_feed_token");
      expect(
        await p.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await p.context().close();
    }, 60_000);

    it("Remove asks first: Cancel sends nothing; Remove sends DELETE and the feed goes", async () => {
      if (!b()) return;
      const { p, sent } = await page(b()!);
      await p.click(RM("chat"));
      await p.locator('dialog [data-dk="cancel"]').click();
      expect(sent).toEqual([]);
      await p.click(RM("chat"));
      await p.locator('dialog [data-dk="ok"]').click();
      await p.waitForSelector(`${ROW} > p`);
      expect(sent).toEqual([
        { method: "DELETE", name: "chat", body: undefined },
      ]);
      expect(errors).toEqual([]);
      await p.context().close();
    }, 60_000);
  },
);
