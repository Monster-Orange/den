import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { traceDump, tracePage } from "./helpers/page-trace.js";
import {
  reloadable,
  PageNotLoaded,
  retryUnloaded,
  serverAnswers,
} from "./helpers/page-load.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  bindActorSession,
  mintActorToken,
} from "../../../src/sign-in/actor-token.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

jest.setTimeout(90_000);

const ENGINES = ["chromium", "webkit"] as const;
const browsers: Partial<Record<(typeof ENGINES)[number], Browser>> = {};
let s: AgentsPageServer | null = null;
let token = "";

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const e of ENGINES) browsers[e] = await launchBrowser(pw[e]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ requestLog: true });
  const dir = sessionPaths(s.stateDir).dir;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "s-viewer.json"),
    JSON.stringify({ pid: process.pid }),
  );
  const t = mintActorToken(s.stateDir, {
    agentId: "viewer",
    workspace: "north",
    sessionName: "viewer",
  });
  bindActorSession(s.stateDir, t.key, "s-viewer");
  token = t.token;
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [s],
  });
});

function viewLink(next: string): Promise<string> {
  const body = JSON.stringify({ next });
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "localhost",
        port: s!.port,
        path: "/api/agents/self/view",
        method: "POST",
        agent: false,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
        },
      },
      (res) => {
        let buf = "";
        res.on("data", (d: Buffer) => (buf += d.toString()));
        res.on("end", () => {
          try {
            const j = JSON.parse(buf) as { url?: string };
            if (res.statusCode === 200 && j.url) return resolve(j.url);
          } catch {
            /* empty */
          }
          reject(new Error(`view link refused: ${res.statusCode}`));
        });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

async function open(
  e: (typeof ENGINES)[number],
  notesUnseen = false,
): Promise<Page> {
  const ctx = await browsers[e]!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  if (notesUnseen) return ctx.newPage();
  await seeWhatsNew(ctx, s!.base);
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  return ctx.newPage();
}

interface Load {
  ready: (p: Page) => Promise<void>;
  watch?: (p: Page) => void;
  failed?: (p: Page, trace: string[]) => Promise<void>;
}

function viewPage(
  e: (typeof ENGINES)[number],
  next: string,
  { ready, watch, failed }: Load,
  { notesUnseen = false } = {},
): Promise<{ p: Page; trace: string[] }> {
  return retryUnloaded(
    `the ${e} view of ${next}`,
    async () => {
      const p = await open(e, notesUnseen);
      const trace = tracePage(p);
      watch?.(p);
      try {
        await p.goto(await viewLink(next));
        await ready(p);
      } catch (err) {
        if (!reloadable(trace, s!.requests())) {
          await failed?.(p, trace);
          throw err;
        }
        const dump = await traceDump(p, trace);
        await p.context().close();
        throw new PageNotLoaded(`${(err as Error).message}\n${dump}`);
      }
      return { p, trace };
    },
    () =>
      serverAnswers({ exitCode: null, signalCode: null }, `${s!.base}/login`),
  );
}

const liveWrites = (p: Page, root: string) =>
  p.evaluate((root) => {
    const keep =
      '[role="tab"],[aria-haspopup],[aria-expanded],[aria-controls],' +
      '[data-nav],[data-visit],[data-den-view-ok],input[type="search"],' +
      '[role="combobox"],[role="searchbox"]';
    const kinds = ["button", "input", "select", "textarea"];
    return [
      ...document.querySelectorAll<HTMLElement>(
        kinds.map((k) => `${root} ${k}`).join(","),
      ),
    ]
      .filter(
        (el) =>
          !el.closest("#den-banners") &&
          !el.matches(keep) &&
          !(el as HTMLButtonElement).disabled,
      )
      .map((el) => el.outerHTML.slice(0, 120));
  }, root);

async function dumpNoBanner(
  p: Page,
  seen: string[],
  trace: string[],
): Promise<void> {
  const page = await p
    .evaluate(async () => {
      const text = await fetch("/api/session?welcome=1", { cache: "no-store" })
        .then(async (r) => `${r.status} ${(await r.text()).slice(0, 400)}`)
        .catch((x) => `fetch failed ${String(x)}`);
      return {
        url: location.href,
        readyState: document.readyState,
        viewAttr: document.documentElement.getAttribute("data-den-view"),
        content: document
          .getElementById("den-content")
          ?.outerHTML.slice(0, 300),
        banners: document
          .getElementById("den-banners")
          ?.outerHTML.slice(0, 400),
        dialogOpen: !!document.querySelector("dialog[open]"),
        localStorage: Object.fromEntries(
          Object.keys(localStorage).map((k) => [
            k,
            (localStorage.getItem(k) ?? "").slice(0, 80),
          ]),
        ),
        session: text,
      };
    })
    .catch((x) => ({ evaluateFailed: String(x) }));
  const cookies = (await p.context().cookies()).map((c) => ({
    name: c.name,
    domain: c.domain,
    path: c.path,
    secure: c.secure,
    httpOnly: c.httpOnly,
    sameSite: c.sameSite,
    expires: c.expires,
    valueLength: c.value.length,
  }));
  console.warn(
    `no view banner (issue 2301): ${JSON.stringify({ page, cookies, seen: seen.slice(-40) }, null, 1)}\n${await traceDump(p, trace)}`,
  );
}

const audit = () =>
  fs
    .readFileSync(path.join(s!.stateDir, "audit.jsonl"), "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe.each(ENGINES)("issue 796 in %s: an agent's read-only view", (e) => {
  it.each([
    ["Agents", "/agents", "/agents", "#den-content", "#den-content"],
    [
      "Settings",
      "/settings",
      "/?settings=general",
      'dialog#dn-settings[open] section[data-pane="general"]:not([hidden]) [data-entry]',
      "dialog#dn-settings[open]",
    ],
    ["Terminals", "/terminals", "/terminals", "#den-content", "#den-content"],
  ])(
    "opens %s read-only, with no live write buttons",
    async (_n, next, lands, sel, root) => {
      if (!browsers[e] || !s) return;
      const at = new URL(lands, s.base);
      const { p } = await viewPage(e, next, {
        ready: async (p) => {
          await p.waitForURL(
            (u) => u.pathname === at.pathname && u.search === at.search,
            { timeout: 20_000 },
          );
          await p.waitForSelector(sel, { timeout: 20_000 });
          await p.locator('[data-banner="view"]').waitFor({ timeout: 20_000 });
        },
      });
      expect(await p.locator(sel).count()).toBeGreaterThan(0);
      const banner = p.locator('[data-banner="view"]');
      expect(await banner.textContent()).toContain("agent:viewer");
      expect(
        await p.evaluate(() =>
          document.documentElement.getAttribute("data-den-view"),
        ),
      ).toBe("read-only");
      await p.waitForLoadState("networkidle");
      expect(await liveWrites(p, root)).toEqual([]);
      await p.context().close();
    },
  );

  it("What's new doesn't open by itself over the page, and the version still opens it (issue 3641)", async () => {
    if (!browsers[e] || !s) return;
    const { p } = await viewPage(
      e,
      "/agents",
      {
        ready: async (p) => {
          await p.locator('[data-banner="view"]').waitFor({ timeout: 20_000 });
          await p.locator("#v-pip").waitFor({
            state: "visible",
            timeout: 20_000,
          });
        },
      },
      { notesUnseen: true },
    );
    await p.waitForLoadState("networkidle");
    expect(await p.locator("dialog[open]").count()).toBe(0);
    await p.click("#version-pill");
    await p.locator("#cl-body .cl-ver").first().waitFor({ timeout: 10_000 });
    await p.context().close();
  });

  it("opens a view the browser failed to load once more, with a new link and page, and nothing else", async () => {
    if (!browsers[e] || !s) return;
    const unloaded = (p: Page, file = "/i18n/en.js") =>
      (p as unknown as { emit(k: string, v: unknown): void }).emit(
        "requestfailed",
        {
          url: () => `${s!.base}${file}`,
          failure: () => ({
            errorText: "WebKit encountered an internal error",
          }),
        },
      );
    const tried = async (broke: boolean | "server") => {
      const pages: Page[] = [];
      const opened = await viewPage(e, "/settings", {
        watch: (p) => {
          pages.push(p);
        },
        ready: async (p) => {
          if (pages.length > 1) return;
          if (broke === "server") {
            await p.evaluate(() => fetch("/no-such-file-2301.js"));
            unloaded(p, "/no-such-file-2301.js");
          } else if (broke) unloaded(p);
          throw new Error("no banner");
        },
      }).then(
        ({ p }) => p,
        () => null,
      );
      return { pages, opened };
    };

    const again = await tried(true);
    expect(again.pages.length).toBe(2);
    expect(again.opened).toBe(again.pages[1]);
    expect(again.pages[0]!.isClosed()).toBe(true);
    await again.opened!.context().close();

    const other = await tried(false);
    expect(other.pages.length).toBe(1);
    expect(other.opened).toBeNull();
    await other.pages[0]!.context().close();

    const refused = await tried("server");
    const answered = s!
      .requests()
      .filter((r) => r.endsWith(" /no-such-file-2301.js"));
    expect(answered.length).toBeGreaterThan(0);
    expect(answered.filter((r) => r.startsWith("200 "))).toEqual([]);
    expect(refused.pages.length).toBe(1);
    expect(refused.opened).toBeNull();
    await refused.pages[0]!.context().close();
  });

  it("each write the page could send is refused and logged as the agent", async () => {
    if (!browsers[e] || !s) return;
    const seen: string[] = [];
    const { p } = await viewPage(e, "/settings", {
      watch: (p) => {
        seen.length = 0;
        p.on("console", (m) =>
          seen.push(`console ${m.type()} ${m.text().slice(0, 200)}`),
        );
        p.on("pageerror", (x) =>
          seen.push(`pageerror ${x.message.slice(0, 200)}`),
        );
        p.on("response", (r) => {
          if (/\/api\/session|\/auth|\/settings/.test(r.url()))
            seen.push(`response ${r.status()} ${new URL(r.url()).pathname}`);
        });
      },
      ready: (p) =>
        p.locator('[data-banner="view"]').waitFor({ timeout: 20_000 }),
      failed: (p, trace) => dumpNoBanner(p, seen, trace),
    });
    const tries = [
      ["POST", "/api/settings", { language: "es" }],
      ["POST", "/api/approvals/a1/decide", { decision: "allow" }],
      ["POST", "/api/workspaces/north/agents/viewer/start", {}],
      ["POST", "/api/workspaces/north/agents/viewer/stop", {}],
    ] as const;
    for (const [method, url, body] of tries) {
      const r = await p.evaluate(
        async ([m, u, b]) => {
          const res = await fetch(u, {
            method: m,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(b),
          });
          const j = (await res.json().catch(() => ({}))) as { code?: string };
          return [res.status, j.code ?? ""];
        },
        [method, url, body] as const,
      );
      expect([url, ...r]).toEqual([url, 403, "agent_view"]);
    }
    const terminal = await p.evaluate(async () => {
      const me = (await (await fetch("/api/session")).json()) as {
        csrf?: string;
      };
      return new Promise<string>((done) => {
        const ws = new WebSocket(`ws://${location.host}/api/sessions/s1/io`, [
          "den.io",
          `den.csrf.${me.csrf ?? ""}`,
        ]);
        ws.onopen = () => done("open");
        ws.onerror = () => done("refused");
        ws.onclose = () => done("refused");
      });
    });
    expect(terminal).toBe("refused");
    const rows = audit().filter(
      (r) => r.verb === "agent-view" && r.outcome === "refused",
    );
    const posts = rows.filter(
      (r) =>
        r.principal === "agent:viewer" && String(r.detail).startsWith("POST "),
    );
    expect(posts.length).toBeGreaterThanOrEqual(tries.length);
    expect(rows.some((r) => String(r.detail).startsWith("WS "))).toBe(true);
    await p.context().close();
  });
});
