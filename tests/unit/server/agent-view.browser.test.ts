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
  s = await startAgentsPageServer();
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

async function open(e: (typeof ENGINES)[number]): Promise<Page> {
  const ctx = await browsers[e]!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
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
      const p = await open(e);
      await p.goto(await viewLink(next));
      const at = new URL(lands, s.base);
      await p.waitForURL(
        (u) => u.pathname === at.pathname && u.search === at.search,
        {
          timeout: 20_000,
        },
      );
      await p.waitForSelector(sel, { timeout: 20_000 });
      expect(await p.locator(sel).count()).toBeGreaterThan(0);
      const banner = p.locator('[data-banner="view"]');
      await banner.waitFor({ timeout: 20_000 });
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

  it("each write the page could send is refused and logged as the agent", async () => {
    if (!browsers[e] || !s) return;
    const p = await open(e);
    const seen: string[] = [];
    const trace = tracePage(p);
    p.on("console", (m) =>
      seen.push(`console ${m.type()} ${m.text().slice(0, 200)}`),
    );
    p.on("pageerror", (x) => seen.push(`pageerror ${x.message.slice(0, 200)}`));
    p.on("response", (r) => {
      if (/\/api\/session|\/auth|\/settings/.test(r.url()))
        seen.push(`response ${r.status()} ${new URL(r.url()).pathname}`);
    });
    await p.goto(await viewLink("/settings"));
    try {
      await p.locator('[data-banner="view"]').waitFor({ timeout: 20_000 });
    } catch (err) {
      await dumpNoBanner(p, seen, trace);
      throw err;
    }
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
