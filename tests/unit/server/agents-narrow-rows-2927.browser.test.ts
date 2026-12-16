import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as path from "path";
import type { Browser, Page } from "playwright";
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
const NAMES = ["ana", "bo"];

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
  for (const id of NAMES) {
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
      persona: "planner",
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-north:${id}`,
    });
  }
  host.close();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

async function open(lang: string, scheme: "light" | "dark"): Promise<Page> {
  await s!.settings({ language: lang });
  const ctx = await browser!.newContext({
    viewport: { width: 390, height: 844 },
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
      sessions: { agent?: string; mcpStale?: unknown; restartQueued?: true }[];
    };
    for (const x of body.sessions)
      if (x.agent && NAMES.includes(x.agent)) {
        x.mcpStale = {
          adds: [],
          drops: [],
          den: { from: "0.0.1-old", to: "0.0.2-new" },
        };
        x.restartQueued = true;
      }
    await r.fulfill({ response: res, json: body });
  });
  await p.route("**/api/agents/restart-status*", (r) =>
    r.fulfill({
      contentType: "application/json",
      json: {
        agents: NAMES.map((id) => ({ id, workspace: "north", state: "turn" })),
        run: { total: 2, done: 0 },
      },
    }),
  );
  await signInPage(p, s!.stateDir, s!.base, "/agents");
  await p.waitForSelector('[data-rs-agent="bo"][data-rs-state="turn"]', {
    timeout: 20_000,
  });
  return p;
}

const LANGS = ["en", "es", "ja"];
const SCHEMES = ["light", "dark"] as const;

describe.each(LANGS.flatMap((l) => SCHEMES.map((c) => [l, c] as const)))(
  "issue 2927, Agents page at 390 px (%s, %s)",
  (lang, scheme) => {
    it("the version tag stays inside its row", async () => {
      if (!browser) return;
      const p = await open(lang, scheme);
      const box = await p.evaluate(() => {
        const tag = document.querySelector("#agl [data-id] [data-mcp-stale]");
        const row = tag?.closest("[data-id]");
        const t = tag?.getBoundingClientRect();
        const r = row?.getBoundingClientRect();
        const more = row?.querySelector(
          '[data-act="row-menu"], .agmore, button',
        );
        const m = more?.getBoundingClientRect();
        return t && r
          ? { tagRight: t.right, rowRight: r.right, moreLeft: m?.left ?? null }
          : null;
      });
      const shots = process.env.DEN_2927_SHOTS;
      if (shots)
        await p.screenshot({
          path: path.join(shots, `narrow-${lang}-${scheme}-390.png`),
        });
      expect(box).not.toBeNull();
      expect(box!.tagRight).toBeLessThanOrEqual(box!.rowRight + 0.5);
      await p.context().close();
    }, 60_000);

    it("every row's status line can be scrolled into view inside the list card", async () => {
      if (!browser) return;
      const p = await open(lang, scheme);
      for (const id of NAMES) {
        const line = p.locator(`[data-rs-agent="${id}"] [data-rs-line]`);
        await line.scrollIntoViewIfNeeded();
        const fit = await p.evaluate((who) => {
          const el = document.querySelector(
            `[data-rs-agent="${who}"] [data-rs-line]`,
          );
          const card =
            document.querySelector("#agl")?.closest(".agl") ??
            document.querySelector(".agl");
          const l = el?.getBoundingClientRect();
          const c = card?.getBoundingClientRect();
          return l && c
            ? {
                top: l.top,
                bottom: l.bottom,
                cTop: c.top,
                cBottom: c.bottom,
                vh: innerHeight,
              }
            : null;
        }, id);
        expect(fit).not.toBeNull();
        expect(fit!.top).toBeGreaterThanOrEqual(fit!.cTop - 1);
        expect(fit!.bottom).toBeLessThanOrEqual(fit!.cBottom + 1);
      }
      await p.context().close();
    }, 60_000);
  },
);
