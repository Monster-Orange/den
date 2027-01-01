import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { parse, stringify } from "yaml";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { catalogOf } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

const LANGS = ["en", "es", "ja"];
const OLD_HUB = { origin: "https://old-hub.example.test" };
const NORTH = { id: "proj_new1", slug: "north-star", name: "North Star" };
const SOUTH_A = { id: "proj_new2", slug: "south-a", name: "South A" };
const SOUTH_B = { id: "proj_new3", slug: "south-b", name: "South B" };
const COMPANY = { slug: "new-co", name: "New Co" };

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let hub: http.Server | null = null;
let hubUrl = "";
let down = false;
let northName = NORTH.name;
const plans: unknown[] = [];
let tokens = 0;
const errors: string[] = [];

function startHub(): Promise<void> {
  hub = http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://localhost");
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (down) return json(503, { error: "unavailable" });
      if (u.pathname === "/connect") {
        const back = new URL(u.searchParams.get("redirect_uri")!);
        back.searchParams.set("code", "code-167");
        back.searchParams.set("state", u.searchParams.get("state")!);
        res.writeHead(302, { location: back.href });
        return res.end();
      }
      if (u.pathname === "/connect/token") tokens++;
      if (u.pathname === "/connect/token")
        return json(200, {
          token: "hubi_TESTONLY_167",
          install: "den on test-box",
          role: "member",
          company: COMPANY,
        });
      if (u.pathname === "/connect/whoami")
        return json(200, {
          install: "den on test-box",
          role: "member",
          login: "pat",
          person: { id: "u_me" },
          company: COMPANY,
        });
      const all = [{ ...NORTH, name: northName }, SOUTH_A, SOUTH_B];
      const choice = (p: typeof NORTH) => ({ ...p, project_id: p.id });
      if (u.pathname === "/api/projects/suggest") {
        const ws = u.searchParams.get("workspace");
        const fits = ws === "north" ? all.slice(0, 1) : all.slice(1);
        return json(200, {
          suggestions: fits.map((p) => ({ ...choice(p), why: "repo" })),
          projects: all.map(choice),
        });
      }
      if (u.pathname === "/api/projects/plan" && req.method === "POST") {
        plans.push(JSON.parse(raw));
        return json(200, {
          held: "held_1",
          state: "pending",
          url: `${hubUrl}/held/held_1`,
        });
      }
      const one = all.find((p) => u.pathname === `/api/projects/${p.id}`);
      if (one) return json(200, { project: one });
      return json(404, { error: "not_found" });
    });
  });
  return new Promise((done) =>
    hub!.listen(0, "localhost", () => {
      hubUrl = `http://localhost:${(hub!.address() as AddressInfo).port}`;
      done();
    }),
  );
}

const workspacesFile = () =>
  path.join(s!.tmp, "dist", "config", "local", "workspaces.yml");

type Projects = {
  workspaces: Record<string, { hub_project?: Record<string, unknown> }>;
};

const projects = () =>
  parse(fs.readFileSync(workspacesFile(), "utf-8")) as Projects;

const linkOf = (ws: string) => projects().workspaces[ws]?.hub_project;

const said = (lang: string, key: string, vars: Record<string, string> = {}) =>
  Object.entries(vars).reduce(
    (text, [k, v]) => text.replace(`{${k}}`, v),
    catalogOf(lang)[key]!,
  );

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  await startHub();
  s = await startAgentsPageServer({
    userYml: `hub:\n  url: ${hubUrl}\n  names_check_seconds: 5\n`,
  });
  const file = projects();
  file.workspaces.north!.hub_project = {
    id: "proj_old1",
    slug: "north-star",
    name: "North Star",
    hub: OLD_HUB,
  };
  file.workspaces.south!.hub_project = {
    id: "proj_old2",
    slug: "south",
    name: "South",
    hub: OLD_HUB,
  };
  fs.writeFileSync(workspacesFile(), stringify(file));
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
  hub?.closeAllConnections();
  hub?.close();
});

const skip = () => !browser;

async function page(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  await seeWhatsNew(ctx, s!.base);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, "/");
  return p;
}

async function inEach(
  check: (p: Page, lang: string) => Promise<void>,
): Promise<void> {
  for (const lang of LANGS) {
    expect(await s!.settings({ language: lang })).toBe(200);
    const p = await page();
    try {
      await check(p, lang);
    } finally {
      await p.context().close();
    }
  }
  await s!.settings({ language: null });
}

const NAME = 'dialog[open] [data-entry="workspace.name"]';
const STATUS = `${NAME} [role="status"]`;
const ASK = 'dialog[open] form[data-entry="workspace.name.ask"]';
const act = (verb: string) =>
  `${NAME} button[data-dn-action="workspace.name|${verb}"]`;

const openName = (p: Page) =>
  openSettingRow(p, s!.base, "workspace.name", { project: "north" });

const statusSays = (p: Page, text: string) =>
  until(`the name row to say ${text}`, async () =>
    (await p.innerText(STATUS)).includes(text),
  );

const pickRow = (p: Page, lang: string) =>
  p.locator("#den-bell-pop [data-id]", {
    hasText: said(lang, "bell.m.pick", { n: "2" }),
  });

async function openBell(p: Page): Promise<void> {
  const bellLoaded = (q: Page) =>
    until(
      "the bell to list what it has",
      async () => (await q.locator("#den-bell-pop [data-bell]").count()) > 0,
    );
  await p.click("#den-bell");
  await p.locator("#den-bell-pop").waitFor();
  await bellLoaded(p);
}

describe("issue 167: project names, unclear matches and the pick bell", () => {
  it("after Connect to a new Hub the bell says projects need a pick, in en, es and ja", async () => {
    if (skip()) return;
    const p = await page();
    try {
      await openSettingRow(p, s!.base, "agents.hub");
      await p.fill('dialog[open] [data-entry="agents.hub|url"] input', hubUrl);
      await p.click(
        'dialog[open] [data-entry="agents.hub|connect"] button[type="submit"]',
      );
      await until("Hub to give the token", async () => tokens > 0);
      await until("the browser to be back on Den", async () => {
        const u = new URL(p.url());
        return u.origin === s!.base && u.pathname !== "/hub/callback";
      });
    } finally {
      await p.context().close();
    }
    await inEach(async (q, lang) => {
      await openBell(q);
      await pickRow(q, lang).waitFor({ timeout: 30_000 });
    });
  }, 180_000);

  it("the person picks the unclear one, links the clear one, and the bell clears", async () => {
    if (skip()) return;
    const p = await page();
    try {
      await openBell(p);
      await pickRow(p, "en").click();
      const row = (what: string) => `dialog[open] [data-hub-${what}]`;
      await p.waitForSelector(row('rv-row="south"'), { timeout: 30_000 });
      expect(await p.innerText(row('rv-row="north"'))).toContain(NORTH.name);
      expect(linkOf("north")?.id).toBe("proj_old1");
      await p.click(row('rv-change="south"'));
      await p.click(row(`pick-id="${SOUTH_B.id}"`));
      await p.click(row("pick-use"));
      await p.click(row("rv-apply"));
      await p.waitForSelector(row("rv-done"));
      expect(linkOf("north")).toMatchObject({
        id: NORTH.id,
        hub: { origin: hubUrl },
      });
      expect(linkOf("south")).toMatchObject({
        id: SOUTH_B.id,
        hub: { origin: hubUrl },
      });
    } finally {
      await p.context().close();
    }
    const q = await page();
    try {
      await openBell(q);
      expect(await pickRow(q, "en").count()).toBe(0);
    } finally {
      await q.context().close();
    }
  }, 120_000);

  it("Hub unreachable: the row says so with Try again, in en, es and ja", async () => {
    if (skip()) return;
    const checks = path.join(s!.stateDir, "hub-names-check.json");
    await until(
      "Den to have asked Hub for its names once",
      async () =>
        fs.existsSync(checks) &&
        fs.readFileSync(checks, "utf-8").includes("okAt"),
      { timeout: 30_000, every: 500 },
    );
    down = true;
    await inEach(async (p, lang) => {
      const [start = ""] = said(lang, "pname.offline").split("{n}");
      expect(start).not.toBe("");
      await until(
        "the unreachable line",
        async () => {
          await openName(p);
          return (await p.locator(act("retry")).count()) > 0;
        },
        { timeout: 30_000, every: 2_000 },
      );
      expect(await p.innerText(STATUS)).toContain(start);
      expect(await p.innerText(act("retry"))).toBe(said(lang, "pname.retry"));
    });
    const p = await page();
    try {
      await openName(p);
      await p.locator(act("retry")).waitFor();
      down = false;
      await p.click(act("retry"));
      await p.waitForSelector(act("retry"), { state: "detached" });
    } finally {
      await p.context().close();
    }
  }, 180_000);

  it("Rename asks Hub, waits in en, es and ja, and the new name arrives", async () => {
    if (skip()) return;
    const p = await page();
    try {
      await openName(p);
      await p.click(act("rename"));
      await p.fill(`${ASK} input[name="name"]`, "Polaris");
      await p.click(`${ASK} button[type="submit"]`);
      await statusSays(p, said("en", "pname.pending", { to: "Polaris" }));
    } finally {
      await p.context().close();
    }
    expect(JSON.stringify(plans)).toContain("Polaris");
    expect(linkOf("north")?.name).toBe(NORTH.name);
    await inEach(async (q, lang) => {
      await openName(q);
      await statusSays(q, said(lang, "pname.pending", { to: "Polaris" }));
    });
    northName = "Polaris";
    await until(
      "Den to take the new name from Hub",
      async () => linkOf("north")?.name === "Polaris",
      { timeout: 30_000, every: 500 },
    );
    const q = await page();
    try {
      await openName(q);
      await statusSays(q, "Polaris");
      expect(await q.innerText(STATUS)).not.toContain(
        said("en", "pname.pending", { to: "Polaris" }),
      );
    } finally {
      await q.context().close();
    }
    expect(errors).toEqual([]);
  }, 180_000);
});
