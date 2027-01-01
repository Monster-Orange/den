import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser } from "playwright";
import { parse, stringify } from "yaml";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

const OLD = {
  id: "proj_old1",
  slug: "notes",
  name: "Notes",
  hub: { origin: "https://old-hub.example.test" },
};
const NEW = { project_id: "proj_new1", slug: "notes", name: "Notes" };
const COMPANY = { slug: "new-co", name: "New Co" };

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let hub: http.Server | null = null;
let hubUrl = "";
const connects: URLSearchParams[] = [];
const errors: string[] = [];

function startHub(): Promise<void> {
  hub = http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://localhost");
    const json = (status: number, body: unknown) => {
      req.resume();
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (u.pathname === "/connect") {
      connects.push(u.searchParams);
      const back = new URL(u.searchParams.get("redirect_uri")!);
      back.searchParams.set("code", "code-646");
      back.searchParams.set("state", u.searchParams.get("state")!);
      res.writeHead(302, { location: back.href });
      return res.end();
    }
    if (u.pathname === "/connect/token")
      return json(200, {
        token: "hubi_TESTONLY_646",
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
    if (u.pathname === "/api/projects/suggest") {
      const north = u.searchParams.get("workspace") === "north";
      return json(200, {
        suggestions: north ? [{ ...NEW, why: "repo" }] : [],
        projects: [NEW],
      });
    }
    return json(404, { error: "not_found" });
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

const linkOf = (ws: string) =>
  (
    parse(fs.readFileSync(workspacesFile(), "utf-8")) as {
      workspaces: Record<string, { hub_project?: Record<string, unknown> }>;
    }
  ).workspaces[ws]?.hub_project;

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
  const file = parse(fs.readFileSync(workspacesFile(), "utf-8")) as {
    workspaces: Record<string, Record<string, unknown>>;
  };
  file.workspaces.north!.hub_project = OLD;
  fs.writeFileSync(workspacesFile(), stringify(file));
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
  hub?.closeAllConnections();
  hub?.close();
});

const skip = () => !browser;

describe("issue 646: Connect to a new Hub and move the project links", () => {
  it("Connect in the browser, confirm the company's project, and the old link is replaced", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 860 },
      reducedMotion: "reduce",
    });
    await seeWhatsNew(ctx, s!.base);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    try {
      await signInPage(p, s!.stateDir, s!.base, "/");
      await openSettingRow(p, s!.base, "agents.hub");
      await p.fill('dialog[open] [data-entry="agents.hub|url"] input', hubUrl);
      await p.click(
        'dialog[open] [data-entry="agents.hub|connect"] button[type="submit"]',
      );
      await until("Hub to be asked", async () => connects.length > 0, {
        timeout: 30_000,
      });
      await until("the browser to be back on Den", async () => {
        const u = new URL(p.url());
        return u.origin === s!.base && u.pathname !== "/hub/callback";
      });
      expect(connects).toHaveLength(1);
      expect(connects[0]!.get("repos")).toContain("acme/notes");

      await openSettingRow(p, s!.base, "agents.hub");
      await until("Settings to name the company", async () =>
        (await p.innerText("dialog[open]")).includes(COMPANY.name),
      );

      await openSettingRow(p, s!.base, "agents.hub_link_all");
      const north = p.locator(
        'dialog[open] [data-entry^="agents.hub_link_all"]',
      );
      await until("north's row to be offered", async () =>
        (await north.allInnerTexts()).join("\n").includes(NEW.name),
      );
      expect(linkOf("north")).toEqual(OLD);
      await p.click(
        'dialog[open] [data-dn-action="agents.hub_link_all|link|north"]',
      );
      await until(
        "north to link to the new company's project",
        async () => linkOf("north")?.id === NEW.project_id,
      );
      expect(linkOf("north")).toMatchObject({
        id: NEW.project_id,
        hub: { origin: hubUrl, company: COMPANY.slug },
      });
    } finally {
      await ctx.close();
    }
    expect(errors).toEqual([]);
  }, 120_000);
});
