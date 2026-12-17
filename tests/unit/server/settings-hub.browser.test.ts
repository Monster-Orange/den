import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { DEFAULT_HUB_URL } from "../../../src/hub-link/hub-url.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  openSettingRow,
  pressFooterSave,
  settledPane,
} from "./helpers/settings-popup.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
const errors: string[] = [];

const TOKEN = "hubi_TESTONLY_conn_7f3a";
const CODE = "code_TESTONLY_51c";

const hub = {
  url: "",
  server: null as http.Server | null,
  deny: false,
  revoked: false,
  seen: [] as { path: string; q: Record<string, string> }[],
  exchanged: [] as Record<string, unknown>[],
  challenge: "",
  redirectUri: "",
};
const company = () => ({
  slug: "acme-co",
  name: "Acme Co",
  url: `${hub.url}/c/acme-co`,
});

function startHub(): Promise<void> {
  const json = (res: http.ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  hub.server = http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    hub.seen.push({ path: u.pathname, q: Object.fromEntries(u.searchParams) });
    const bearer = req.headers.authorization === `Bearer ${TOKEN}`;
    if (u.pathname === "/connect" && req.method === "GET") {
      hub.challenge = u.searchParams.get("code_challenge") ?? "";
      hub.redirectUri = u.searchParams.get("redirect_uri") ?? "";
      const back = new URL(hub.redirectUri);
      back.searchParams.set("state", u.searchParams.get("state") ?? "");
      if (hub.deny) back.searchParams.set("error", "access_denied");
      else back.searchParams.set("code", CODE);
      res.writeHead(303, { location: back.toString() });
      return void res.end();
    }
    if (u.pathname === "/connect/token" && req.method === "POST") {
      let raw = "";
      req.on("data", (c: Buffer) => (raw += c.toString()));
      req.on("end", () => {
        const b = JSON.parse(raw) as Record<string, string>;
        hub.exchanged.push(b);
        const pkce = crypto
          .createHash("sha256")
          .update(b.code_verifier ?? "")
          .digest("base64url");
        if (
          b.grant_type !== "authorization_code" ||
          b.code !== CODE ||
          b.redirect_uri !== hub.redirectUri ||
          pkce !== hub.challenge
        )
          return json(res, 400, { error: "invalid_grant" });
        hub.revoked = false;
        json(res, 200, {
          token: TOKEN,
          install: "den on test-box",
          role: "member",
          company: company(),
          hub_url: hub.url,
          mcp_url: `${hub.url}/mcp`,
        });
      });
      return;
    }
    if (u.pathname === "/connect/whoami") {
      if (!bearer || hub.revoked)
        return json(res, 401, { error: "unauthorized" });
      return json(res, 200, {
        install: "den on test-box",
        role: "member",
        login: "pat",
        company: company(),
        mcp_url: `${hub.url}/mcp`,
      });
    }
    if (u.pathname === "/api/projects/suggest") {
      if (!bearer || hub.revoked)
        return json(res, 401, { error: "unauthorized" });
      return json(res, 200, {
        suggestions: [],
        projects: [
          { project_id: "proj_acme1", slug: "acme-web", name: "Acme Web" },
        ],
      });
    }
    if (u.pathname === "/connect/revoke" && req.method === "POST") {
      if (!bearer || hub.revoked)
        return json(res, 401, { error: "unauthorized" });
      hub.revoked = true;
      return json(res, 200, { revoked: true });
    }
    res.writeHead(404).end();
  });
  return new Promise((r) =>
    hub.server!.listen(0, "127.0.0.1", () => {
      hub.url = `http://127.0.0.1:${(hub.server!.address() as AddressInfo).port}`;
      r();
    }),
  );
}

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  await startHub();
  s = await startAgentsPageServer();
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s, hub.server],
  });
});

const skip = () => !browser;

async function page(answer?: unknown, width = 1440): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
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
  if (answer !== undefined)
    await p.route("**/api/hub", (r) =>
      r.fulfill({
        contentType: "application/json",
        body: JSON.stringify(answer),
      }),
    );
  await signInPage(p, s!.stateDir, s!.base, "/");
  const answered = p.waitForResponse((r) => r.url().endsWith("/api/hub"));
  await openSettingRow(p, s!.base, "agents.hub");
  await answered;
  return p;
}

const HUB = 'dialog[open] [data-entry="agents.hub"]';
const HUB_ROWS =
  'dialog[open] :is([data-entry="agents.hub"], [data-entry^="agents.hub|"])';
const STATUS = `${HUB} [role="status"]`;
const URL_IN = 'dialog[open] [data-entry="agents.hub|url"] input';
const CONNECT_FORM = 'dialog[open] [data-entry="agents.hub|connect"]';
const ADDR_FORM = 'dialog[open] [data-entry="agents.hub|addr"]';
const ACT = (verb: string) =>
  `dialog[open] [data-dn-action="agents.hub|${verb}"]`;
const BTN = (verb: string) =>
  `dialog[open] button[data-dn-action="agents.hub|${verb}"]`;
const CONNECTED = ACT("switch");
const ASK = 'dialog[open][data-dk-kind="confirm"]';
const TOOLS = 'dialog[open] [data-entry="agents.hub|tools"] input';
const TOOLS_NOTE = 'dialog[open] [id="agents.hub|tools-i-help"]';

const shown = (p: Page) =>
  p.$eval(HUB, (el) => !(el as HTMLElement).closest("[hidden]"));
const hubText = (p: Page) =>
  p.$$eval(HUB_ROWS, (els) => els.map((el) => el.textContent ?? "").join(" "));
const hubSays = (p: Page, re: RegExp, timeout = 20_000) =>
  p.waitForFunction(
    ([sel, src]) =>
      [...document.querySelectorAll(sel)].some((el) =>
        new RegExp(src).test(el.textContent ?? ""),
      ),
    [HUB_ROWS, re.source] as const,
    { timeout },
  );
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

describe("#267: Settings › Hub, a section of its own, with Hub's address", () => {
  it("Hub's rows sit in their own section, with the same ids", async () => {
    if (skip()) return;
    const p = await page(undefined);
    const paneOf = (id: string) =>
      p.$eval(`dialog[open] [data-entry="${id}"]`, (el) =>
        el.closest("section[data-pane]")?.getAttribute("data-pane"),
      );
    for (const id of ["agents.hub", "distribution.hub_github"])
      expect(await paneOf(id)).toBe("hub");
    expect(await p.textContent('dialog[open] a[data-pane="hub"]')).toMatch(
      /Hub/,
    );
    expect(await p.innerHTML('dialog[open] section[data-pane="hub"]')).toMatch(
      /docs\/hub\.md/,
    );
    await openSettingRow(p, s!.base, "agents.hub_link_all");
    expect(await paneOf("agents.hub_link_all")).toBe("projects");
    await p.goto(new URL("/?account=alerts", s!.base).href);
    await settledPane(p);
    for (const id of [
      "notifications.hub",
      "notifications.pick",
      "notifications.shared",
    ]) {
      await p.waitForSelector(`dialog[open] [data-entry="${id}"]`);
      expect(await paneOf(id)).toBe("alerts");
    }
    await p.context().close();
  });

  it("a broken address can be fixed here: the check as you type, Save only when it's right", async () => {
    if (skip()) return;
    const p = await page({
      configured: true,
      state: "bad_config",
      url: "http://hub.example.com",
      problem:
        "hub.url must be https (http only to this machine): http://hub.example.com",
    });
    await p.waitForSelector(`${ADDR_FORM} input[name="url"]`);
    await p.fill(`${ADDR_FORM} input[name="url"]`, "http://hub.example.com");
    expect(await p.isVisible("[data-hub-addr-problem]")).toBe(true);
    expect(await p.textContent("[data-hub-addr-problem]")).toMatch(
      /https:\/\//,
    );
    expect(await p.isDisabled(`${ADDR_FORM} button[type="submit"]`)).toBe(true);
    await p.fill(`${ADDR_FORM} input[name="url"]`, "https://hub.example.com");
    expect(await p.isVisible("[data-hub-addr-problem]")).toBe(false);
    expect(await p.isDisabled(`${ADDR_FORM} button[type="submit"]`)).toBe(
      false,
    );
    await p.context().close();
  });

  it("connected: the company shows; Save of a new address disconnects, writes it, and restarts Den", async () => {
    if (skip()) return;
    const p = await page({
      configured: true,
      connected: true,
      state: "connected",
      url: "https://hub.example.com",
      team: "Example Co",
    });
    await p.route("**/api/hub?rail=1", (r) =>
      r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          connected: true,
          state: "connected",
          url: "https://hub.example.com",
          team: "Example Co",
        }),
      }),
    );
    const calls: string[] = [];
    await p.route("**/api/hub/disconnect", (r) => {
      calls.push("disconnect");
      return r.fulfill({
        contentType: "application/json",
        body: '{"ok":true,"message":"Disconnected."}',
      });
    });
    await p.route("**/api/settings", (r) => {
      if (r.request().method() !== "POST") return r.fallback();
      calls.push(`settings ${r.request().postData()}`);
      return r.fulfill({
        contentType: "application/json",
        body: '{"ok":true}',
      });
    });
    await p.route("**/api/web/restart", (r) => {
      calls.push("restart");
      return r.abort();
    });
    expect(await hubText(p)).toMatch(/Example Co/);
    expect(await p.isVisible(`${ADDR_FORM} input[name="url"]`)).toBe(false);
    await p.click(ACT("address"));
    await p.waitForSelector(`${ADDR_FORM} input[name="url"]`);
    expect(await p.inputValue(`${ADDR_FORM} input[name="url"]`)).toBe(
      "https://hub.example.com",
    );
    await p.fill(`${ADDR_FORM} input[name="url"]`, "not a url");
    await p.waitForSelector("[data-hub-addr-problem]");
    expect(await p.isVisible("[data-hub-addr-problem]")).toBe(true);
    expect(await p.isDisabled(`${ADDR_FORM} button[type="submit"]`)).toBe(true);
    expect(calls).toEqual([]);
    await p.fill(
      `${ADDR_FORM} input[name="url"]`,
      "https://other.example.com/",
    );
    expect(await p.isDisabled(`${ADDR_FORM} button[type="submit"]`)).toBe(
      false,
    );
    await p.click(`${ADDR_FORM} button[type="submit"]`);
    for (let i = 0; i < 100 && !calls.includes("restart"); i++)
      await p.waitForTimeout(100);
    expect(calls).toEqual([
      "disconnect",
      'settings {"hub_url":"https://other.example.com"}',
      "restart",
    ]);
    await p.context().close();
  });
});

describe("Settings › Hub (HUB-1.7)", () => {
  it("no hub.url: the row asks for Hub's address and Connect; Connect with none says so", async () => {
    if (skip()) return;
    const p = await page(undefined, 375);
    await p.waitForSelector(CONNECT_FORM);
    expect(await shown(p)).toBe(true);
    expect(await p.inputValue(URL_IN)).toBe(DEFAULT_HUB_URL);
    await p.fill(URL_IN, "");
    await p.click(`${CONNECT_FORM} button[type="submit"]`);
    await hubSays(p, /type Hub's address first/);
    expect(await hubText(p)).toMatch(/type Hub's address first/);
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);

  it("connected: Connected, the company as a plain link (this tab, D51), role, who signed in, this install, Disconnect", async () => {
    if (skip()) return;
    const p = await page({
      configured: true,
      url: "https://hub.example.test",
      connected: true,
      state: "connected",
      team: "Acme Co",
      teamUrl: "https://hub.example.test/c/acme-co",
      role: "member",
      login: "pat",
      label: "den on north-box",
      allowTools: true,
    });
    await p.waitForSelector(CONNECTED);
    const text = await hubText(p);
    for (const t of [
      "hub.example.test",
      "Connected",
      "Acme Co",
      "member",
      "pat",
      "den on north-box",
    ])
      expect(text).toContain(t);
    expect(
      await p.$eval(`${HUB} a[href*="/c/acme-co"]`, (a) => [
        a.getAttribute("target"),
        a.getAttribute("href"),
      ]),
    ).toEqual([null, "https://hub.example.test/c/acme-co"]);
    expect(await p.$(ACT("disconnect"))).not.toBeNull();
    expect(await p.$(BTN("connect"))).toBeNull();
    await p.context().close();
  }, 60_000);

  it("a token Hub refuses: says so and offers Reconnect; fits at 375", async () => {
    if (skip()) return;
    const p = await page(
      {
        configured: true,
        url: "https://hub.example.test",
        connected: false,
        state: "rejected",
        problem: "Hub refused it (401)",
      },
      375,
    );
    await p.waitForSelector(BTN("connect"));
    expect(await p.textContent(STATUS)).toMatch(/Reconnect/);
    expect(await p.textContent(BTN("connect"))).toBe("Reconnect");
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);

  it("a role that may no longer connect: ask an admin, never a retry", async () => {
    if (skip()) return;
    const p = await page({
      configured: true,
      url: "https://hub.example.test",
      connected: false,
      state: "forbidden",
      problem: "your role (viewer) no longer allows Den installs",
    });
    await p.waitForSelector(STATUS);
    expect(await p.textContent(STATUS)).toMatch(/Ask a Hub admin/);
    expect(await p.$(BTN("connect"))).toBeNull();
    await p.context().close();
  }, 60_000);

  it("Hub unreachable: Disconnect removes nothing, then offers to remove it here anyway", async () => {
    if (skip()) return;
    const p = await page({
      configured: true,
      url: "https://hub.example.test",
      connected: false,
      state: "unreachable",
      problem: "Hub did not answer in 5000 ms",
    });
    const posted: unknown[] = [];
    await p.route("**/api/hub/disconnect", (r) => {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      posted.push(body);
      return body.force
        ? r.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              ok: true,
              revoked: false,
              message: "Disconnected. Hub couldn't be reached.",
            }),
          })
        : r.fulfill({
            status: 502,
            contentType: "application/json",
            body: JSON.stringify({
              ok: false,
              error: "Hub couldn't revoke the token. Nothing was removed.",
            }),
          });
    });
    await p.click(ACT("disconnect"));
    const ask = p.locator(ASK);
    await ask.waitFor();
    expect(await ask.textContent()).toContain(
      enText("set.ui.hub.disconnectWarn"),
    );
    expect(
      await p.evaluate(() => document.activeElement?.getAttribute("data-dk")),
    ).toBe("cancel");
    await p.click(`${ASK} [data-dk="cancel"]`);
    await ask.waitFor({ state: "detached" });
    expect(await ask.isHidden()).toBe(true);
    expect(
      await p.evaluate(() =>
        document.activeElement?.getAttribute("data-dn-action"),
      ),
    ).toBe("agents.hub|disconnect");
    await p.click(ACT("disconnect"));
    await ask.waitFor();
    await p.keyboard.press("Escape");
    await ask.waitFor({ state: "detached" });
    expect(await ask.isHidden()).toBe(true);
    expect(posted).toEqual([]);
    await p.click(ACT("disconnect"));
    await p.click(`${ASK} [data-dk="ok"]`);
    await p.waitForSelector(ACT("force"));
    expect(await p.textContent(STATUS)).toMatch(/Nothing was removed/);
    await p.unroute("**/api/hub");
    await p.route("**/api/hub", (r) =>
      r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          url: "https://hub.example.test",
          connected: false,
          state: "no_token",
        }),
      }),
    );
    await p.click(ACT("force"));
    await p.waitForSelector(CONNECT_FORM);
    expect(posted).toEqual([{}, { force: true }]);
    expect(await p.textContent(STATUS)).toMatch(/Disconnected/);
    expect(await p.inputValue(URL_IN)).toBe("https://hub.example.test");
    await p.context().close();
  }, 60_000);

  it("Hub's tools: on with its note; unchecking saves hub_allow_tools false", async () => {
    if (skip()) return;
    const answer = {
      configured: true,
      url: "https://hub.example.test",
      connected: true,
      state: "connected",
      allowTools: true,
    };
    const p = await page(answer);
    const posted: unknown[] = [];
    await p.route("**/api/settings", (r) => {
      const body = r.request().postDataJSON() as Record<string, unknown> | null;
      if (
        r.request().method() === "POST" &&
        body &&
        "hub_allow_tools" in body
      ) {
        posted.push(body);
        answer.allowTools = body.hub_allow_tools as boolean;
        return r.fulfill({
          contentType: "application/json",
          body: '{"ok":true}',
        });
      }
      return r.continue();
    });
    await p.unroute("**/api/hub");
    await p.route("**/api/hub", (r) =>
      r.fulfill({
        contentType: "application/json",
        body: JSON.stringify(answer),
      }),
    );
    expect(await p.isChecked(TOOLS)).toBe(true);
    expect(await p.$eval(TOOLS_NOTE, (el) => el.textContent)).toBe(
      enText("set.ui.hub.toolsOn"),
    );
    await p.click(TOOLS);
    expect(posted).toEqual([]);
    await pressFooterSave(p);
    await p.waitForFunction(
      (sel) =>
        /ask before each Hub tool/.test(
          document.querySelector(sel)?.textContent ?? "",
        ),
      TOOLS_NOTE,
    );
    expect(posted).toEqual([{ hub_allow_tools: false }]);
    expect(await p.isChecked(TOOLS)).toBe(false);
    await p.context().close();
  }, 60_000);

  it("D44: agents started before Hub connected: the offer to restart them at their next idle", async () => {
    if (skip()) return;
    const p = await page(
      {
        configured: true,
        url: "https://hub.example.test",
        connected: true,
        state: "connected",
        allowTools: true,
        connect: { ok: true, message: "Connected to Hub." },
      },
      375,
    );
    const asked: string[] = [];
    const JOB_CMD = "npm run dev";
    const stale = [
      {
        id: "planner",
        workspace: "north",
        stale: { adds: ["hub"], drops: [] },
      },
      { id: "scout", workspace: "south", stale: { adds: ["hub"], drops: [] } },
    ];
    await p.route("**/api/agents/stale*", (r) => {
      asked.push(new URL(r.request().url()).search);
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ agents: stale }),
      });
    });
    let restarts = 0;
    await p.route("**/api/agents/restart-stale", (r) => {
      restarts++;
      return r.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          pending: stale,
          agents: [
            { id: "planner", workspace: "north", state: "now" },
            {
              id: "scout",
              workspace: "south",
              state: "job",
              job: { command: JOB_CMD, minutes: 12 },
            },
          ],
        }),
      });
    });
    await p.reload();
    await p.waitForSelector('[data-hub-restart="2"]');
    expect(asked).toEqual(["?fresh=1"]);
    expect(await p.textContent("[data-hub-restart]")).toContain(
      "2 agents started before Hub was connected, so they don't have Hub's tools yet.",
    );
    expect(await p.textContent('[data-hub-action="restart-stale"]')).toBe(
      "Restart 2 agents at their next idle",
    );
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.click('[data-hub-action="restart-stale"]');
    await p.waitForSelector('[data-rs-result="2"]');
    expect(restarts).toBe(1);
    expect(
      await p.getAttribute('[data-rs-agent="planner"]', "data-rs-state"),
    ).toBe("now");
    expect(
      await p.getAttribute('[data-rs-agent="scout"]', "data-rs-state"),
    ).toBe("job");
    expect(await p.textContent('[data-rs-agent="scout"]')).toContain(JOB_CMD);
    expect(await p.locator("[data-rs-now]").count()).toBe(1);
    expect(await p.locator('[data-rs-now="scout"]').count()).toBe(1);
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);

  it("D44: no agent out of date, no offer", async () => {
    if (skip()) return;
    const p = await page({
      configured: true,
      url: "https://hub.example.test",
      connected: true,
      state: "connected",
      allowTools: true,
    });
    await p.waitForSelector(CONNECTED);
    await p.waitForTimeout(300);
    expect(await p.$("[data-hub-restart]")).toBeNull();
    await p.context().close();
  }, 60_000);

  it("the real path: declined on Hub comes back saying so, and connects nothing", async () => {
    if (skip()) return;
    hub.deny = true;
    const p = await page();
    await p.fill(URL_IN, hub.url);
    await p.click(`${CONNECT_FORM} button[type="submit"]`);
    await hubSays(p, /declined on Hub/);
    expect(await p.textContent(STATUS)).toMatch(/declined on Hub/);
    expect(new URL(p.url()).searchParams.get("hub")).toBeNull();
    expect(hub.exchanged).toEqual([]);
    await p.waitForSelector(CONNECT_FORM);
    await p.context().close();
    hub.deny = false;
  }, 60_000);

  it("the real path: Connect → Hub → back connected; the token never reaches the page; Disconnect revokes it", async () => {
    if (skip()) return;
    const p = await page();
    const bodies: string[] = [];
    p.on("response", (r) => {
      if (/\/api\/hub|\/hub\/callback/.test(r.url()))
        void r.text().then(
          (t) => bodies.push(t),
          () => undefined,
        );
    });
    await p.fill(URL_IN, hub.url);
    await p.click(`${CONNECT_FORM} button[type="submit"]`);
    await p.waitForSelector(CONNECTED, {
      timeout: 20_000,
    });
    const asked = hub.seen.find((x) => x.path === "/connect")!.q;
    expect(asked.redirect_uri).toBe(`${s!.base}/hub/callback`);
    expect(asked.code_challenge_method).toBe("S256");
    expect(asked.code_challenge).toHaveLength(43);
    expect(asked.state.length).toBeGreaterThanOrEqual(8);
    expect(asked.install).toMatch(/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/);
    expect(await p.textContent(STATUS)).toMatch(/Connected to Acme Co \(/);
    const text = await hubText(p);
    for (const t of ["Acme Co", "member", "pat", "den on test-box"])
      expect(text).toContain(t);
    expect(new URL(p.url()).searchParams.get("hub")).toBeNull();
    const userYml = fs.readFileSync(
      path.join(s!.tmp, "dist", "config", "local", "user.yml"),
      "utf-8",
    );
    expect(userYml).toContain(hub.url);
    expect(userYml).not.toContain(TOKEN);
    const named = /token: file:(\S+)/.exec(userYml)?.[1] ?? "";
    expect(path.dirname(named)).toBe(
      fs.realpathSync(path.join(s!.stateDir, "hub")),
    );
    expect(path.basename(named)).toMatch(/^token-[0-9a-f]{10}$/);
    const file = named;
    expect(fs.readFileSync(file, "utf-8").trim()).toBe(TOKEN);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const replay = await fetch(
      `${s!.base}/hub/callback?state=${encodeURIComponent(asked.state)}&code=${CODE}`,
    );
    expect(replay.status).toBe(400);
    expect(hub.exchanged).toHaveLength(1);
    expect(await p.content()).not.toContain(TOKEN);
    await p.click(ACT("disconnect"));
    await p.click(`${ASK} [data-dk="ok"]`);
    await p.waitForSelector(CONNECT_FORM);
    expect(await p.textContent(STATUS)).toMatch(
      /Hub revoked this install's token/,
    );
    expect(hub.revoked).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
    expect(await p.inputValue(URL_IN)).toBe(hub.url);
    await new Promise((r) => setTimeout(r, 200));
    expect(bodies.length).toBeGreaterThan(0);
    for (const b of bodies) expect(b).not.toContain(TOKEN);
    await p.context().close();
  }, 90_000);

  it("raised no page errors", () => {
    if (skip()) return;
    expect(errors).toEqual([]);
  });
});
