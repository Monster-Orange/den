import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import type { Browser, BrowserContext, Page, Route } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import { openSettingRow } from "../server/helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

type FakeHub = {
  url: string;
  token: string;
  server: http.Server | null;
  down: boolean;
  revoked: boolean;
  challenge: string;
  redirectUri: string;
};

const CODE = "code_TESTONLY_1632";
const oldHub: FakeHub = {
  url: "",
  token: "hubi_TESTONLY_old_1632b",
  server: null,
  down: false,
  revoked: false,
  challenge: "",
  redirectUri: "",
};
const newHub: FakeHub = { ...oldHub, token: "hubi_TESTONLY_new_1632b" };

function startHub(h: FakeHub, slug: string): Promise<void> {
  const json = (res: http.ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const company = () => ({ slug, name: slug, url: `${h.url}/c/${slug}` });
  h.server = http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    const bearer = req.headers.authorization === `Bearer ${h.token}`;
    if (u.pathname === "/connect" && req.method === "GET") {
      h.challenge = u.searchParams.get("code_challenge") ?? "";
      h.redirectUri = u.searchParams.get("redirect_uri") ?? "";
      const back = new URL(h.redirectUri);
      back.searchParams.set("state", u.searchParams.get("state") ?? "");
      back.searchParams.set("code", CODE);
      res.writeHead(303, { location: back.toString() });
      return void res.end();
    }
    if (u.pathname === "/connect/token" && req.method === "POST") {
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString()));
      req.on("end", () => {
        if (h.down) return json(res, 503, { error: "down for maintenance" });
        const b = JSON.parse(raw) as Record<string, string>;
        const pkce = crypto
          .createHash("sha256")
          .update(b.code_verifier ?? "")
          .digest("base64url");
        if (b.code !== CODE || pkce !== h.challenge)
          return json(res, 400, { error: "invalid_grant" });
        h.revoked = false;
        json(res, 200, {
          token: h.token,
          install: "den on test-box",
          role: "member",
          company: company(),
          hub_url: h.url,
          mcp_url: `${h.url}/mcp`,
        });
      });
      return;
    }
    if (u.pathname === "/connect/whoami") {
      if (!bearer || h.revoked) return json(res, 401, { error: "no" });
      return json(res, 200, {
        install: "den on test-box",
        role: "member",
        login: "pat",
        company: company(),
        mcp_url: `${h.url}/mcp`,
      });
    }
    if (u.pathname === "/api/projects/suggest") {
      if (!bearer || h.revoked) return json(res, 401, { error: "no" });
      return json(res, 200, { suggestions: [], projects: [] });
    }
    if (u.pathname === "/connect/revoke" && req.method === "POST") {
      if (!bearer || h.revoked) return json(res, 401, { error: "no" });
      h.revoked = true;
      return json(res, 200, { revoked: true });
    }
    res.writeHead(404).end();
  });
  return new Promise((r) =>
    h.server!.listen(0, "127.0.0.1", () => {
      h.url = `http://127.0.0.1:${(h.server!.address() as AddressInfo).port}`;
      r();
    }),
  );
}

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  await startHub(oldHub, "old-co");
  await startHub(newHub, "new-co");
  s = await startAgentsPageServer();
  const log = (await (await fetch(`${s.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  for (const entry of log) {
    latest = entry.version;
    break;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s, oldHub.server, newHub.server],
  });
});

async function settings(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      return;
    }
  }, latest);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, "/");
  await openSettingRow(p, s!.base, "agents.hub");
  return p;
}

const HUB_ROW = 'dialog[open] [data-entry="agents.hub"]';
const CONNECTED = `${HUB_ROW} button[data-dn-action="agents.hub|switch"]`;
const SWITCHING = `${HUB_ROW} button[data-dn-action="agents.hub|signin"]`;
const rowText = (p: Page) => p.locator(HUB_ROW).textContent();

const userYml = () =>
  fs.readFileSync(
    path.join(s!.tmp, "dist", "config", "local", "user.yml"),
    "utf-8",
  );
const bellKeys = (): string[] => {
  try {
    const f = JSON.parse(
      fs.readFileSync(path.join(s!.stateDir, "notifications.json"), "utf-8"),
    ) as { items?: { msg?: { key?: string } }[] };
    return (f.items ?? []).map((n) => n.msg?.key ?? "");
  } catch {
    return [];
  }
};
const switchFile = () => path.join(s!.stateDir, "hub", "switch.json");

function hubTrace(ctx: BrowserContext): {
  lines: string[];
  note: (what: string) => void;
} {
  const t0 = Date.now();
  const lines: string[] = [];
  const watch = (page: Page, name: string) => {
    page.on("response", (r) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith("/api/hub"))
        lines.push(
          `${Date.now() - t0} ms ${name} ${r.request().method()} ${u.pathname}${u.search} ${r.status()}`,
        );
    });
    page.on("close", () => lines.push(`${Date.now() - t0} ms ${name} closed`));
  };
  const seen = new Set<Page>();
  const add = (page: Page) => {
    if (seen.has(page)) return;
    seen.add(page);
    watch(page, `page${seen.size}`);
  };
  ctx.pages().forEach(add);
  ctx.on("page", (page) => {
    lines.push(`${Date.now() - t0} ms new page`);
    add(page);
  });
  return { lines, note: (what) => lines.push(`${Date.now() - t0} ms ${what}`) };
}

async function hubDump(
  p: Page,
  trace: string[],
  newHubUp: boolean,
): Promise<string> {
  const row = await p
    .locator(HUB_ROW)
    .textContent()
    .catch(() => null);
  return [
    `row: ${row}`,
    `pages: ${p
      .context()
      .pages()
      .map((x) => x.url())
      .join(" | ")}`,
    `user.yml has the new Hub: ${userYml().includes(newHub.url)}`,
    `switch.json exists: ${fs.existsSync(switchFile())}`,
    `old Hub revoked: ${oldHub.revoked}; new Hub down: ${!newHubUp}`,
    ...trace,
  ].join("\n");
}

describe("issue 1632: switching Hubs in the browser", () => {
  it("connected to one Hub, a pending switch shows; a failed sign-in keeps the old Hub and says why; a good one switches", async () => {
    if (!browser) return;
    const p = await settings();
    const trace = hubTrace(p.context());
    await p.fill(
      'dialog[open] [data-entry="agents.hub|connect"] input[name="url"]',
      oldHub.url,
    );
    await p.click(
      'dialog[open] [data-entry="agents.hub|connect"] button[type="submit"]',
    );
    await p.waitForSelector(CONNECTED, {
      timeout: 20_000,
    });
    expect(userYml()).toContain(oldHub.url);

    fs.writeFileSync(
      switchFile(),
      JSON.stringify({
        to: newHub.url,
        from: oldHub.url,
        at: new Date().toISOString(),
      }),
      { mode: 0o600 },
    );
    await p.reload();
    await p.waitForSelector(SWITCHING, {
      timeout: 20_000,
    });
    expect(await rowText(p)).toContain(newHub.url);
    expect(await rowText(p)).toContain(oldHub.url);

    newHub.down = true;
    const held: Route[] = [];
    await p.route("**/api/hub", (r) => void held.push(r));
    const landed = p.context().waitForEvent("page");
    await p.click(SWITCHING);
    const tab = await landed;
    await tab.waitForResponse((r) => new URL(r.url()).pathname === "/api/hub", {
      timeout: 20_000,
    });
    for (const r of held) await r.continue();
    await p.unroute("**/api/hub");
    await tab.close();
    await p
      .locator(HUB_ROW)
      .filter({ hasText: /maintenance|503/ })
      .waitFor({ timeout: 20_000 });
    expect(await rowText(p)).toMatch(/maintenance|503/);
    await p.waitForSelector(CONNECTED);
    expect(userYml()).toContain(oldHub.url);
    expect(userYml()).not.toContain(newHub.url);
    expect(oldHub.revoked).toBe(false);
    expect(bellKeys()).toContain("bell.m.hubSwitchFailed");
    await p.waitForSelector(SWITCHING);

    newHub.down = false;
    trace.note("second sign-in clicked");
    await p.click(SWITCHING);
    await p
      .locator(HUB_ROW)
      .filter({ hasText: "new-co" })
      .waitFor({ timeout: 20_000 })
      .catch(async (e: Error) => {
        throw new Error(
          `${e.message}\n${await hubDump(p, trace.lines, !newHub.down)}`,
        );
      });
    await p.waitForSelector(CONNECTED);
    expect(await p.$(SWITCHING)).toBeNull();
    expect(userYml()).toContain(newHub.url);
    expect(userYml()).not.toContain(oldHub.url);
    expect(oldHub.revoked).toBe(true);
    expect(fs.existsSync(switchFile())).toBe(false);
    for (const t of [oldHub.token, newHub.token])
      expect(await p.content()).not.toContain(t);
    await p.context().close();
  }, 120_000);

  it("raised no page errors", () => {
    if (!browser) return;
    expect(errors).toEqual([]);
  });
});
