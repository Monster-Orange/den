import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { openSettingRow, settledPane } from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { catalogOf } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const ORG = "acme-co";
const REASON = "GitHub answered 503";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let hub: http.Server | null = null;
let tmp = "";
let githubDown = true;
const asked: string[] = [];
const errors: string[] = [];

function startHub(): Promise<string> {
  hub = http.createServer((req, res) => {
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    asked.push(`${req.method} ${p}`);
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    req.resume();
    if (p === "/api/installs/self/github")
      return send(200, {
        orgs: [
          githubDown
            ? {
                org: ORG,
                access: "error",
                covered: 0,
                total: 1,
                error: `Hub couldn't ask GitHub (${REASON})`,
              }
            : { org: ORG, access: "all", covered: 1, total: 1 },
        ],
      });
    if (p === "/api/installs/self/projects")
      return send(200, { setups: [], errors: [], uncovered: [] });
    if (p === "/connect/whoami") return send(200, {});
    if (p === "/api/projects/suggest")
      return send(200, { suggestions: [], projects: [] });
    return send(404, { error: "not_found" });
  });
  return new Promise((done) =>
    hub!.listen(0, "localhost", () =>
      done(`http://localhost:${(hub!.address() as AddressInfo).port}`),
    ),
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
  const url = await startHub();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-526-"));
  fs.writeFileSync(path.join(tmp, "token"), "hubi_TESTONLY_526", {
    mode: 0o600,
  });
  s = await startAgentsPageServer({
    userYml: `hub:\n  url: ${url}\n  token: file:${path.join(tmp, "token")}\n`,
  });
  const repo = path.join(s.tmp, "repos", "notes");
  execFileSync("git", ["init", "-q", repo]);
  execFileSync("git", [
    "-C",
    repo,
    "remote",
    "add",
    "origin",
    `git@github.com:${ORG}/notes.git`,
  ]);
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
  hub?.closeAllConnections();
  hub?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const skip = () => !browser;

async function page(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  const version = (
    (await (await fetch(`${s!.base}/api/changelog`)).json()) as {
      version: string;
    }[]
  )[0]!.version;
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
  }, version);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, "/");
  return p;
}

const text = (lang: string, key: string) =>
  catalogOf(lang)[key]!.replace("{org}", ORG).replace("{reason}", REASON);

const ROW = 'dialog[open] [data-entry="distribution.hub_github"]';

describe("issue 526: Hub can't ask GitHub", () => {
  it.each(["en", "es", "ja"])(
    "%s: Settings says Hub couldn't check, with Check again and no install button",
    async (lang) => {
      if (skip()) return;
      githubDown = true;
      expect(await s!.settings({ language: lang })).toBe(200);
      const p = await page();
      try {
        await openSettingRow(p, s!.base, "distribution.hub_github");
        const row = `${ROW} [data-hubgh-org="${ORG}"]`;
        await p.waitForSelector(row);
        expect(await p.getAttribute(row, "data-hubgh-access")).toBe("error");
        expect(await p.textContent(row)).toContain(text(lang, "hubgh.error"));
        expect(await p.$(`${ROW} [data-hubgh-open]`)).toBeNull();
        expect(await p.$(`${ROW} a[href*="github.com"]`)).toBeNull();

        githubDown = false;
        await p
          .locator(ROW)
          .getByRole("button", { name: text(lang, "hubgh.retry") })
          .click();
        await p.waitForSelector(`${ROW} [data-hubgh-access="all"]`);
      } finally {
        await p.context().close();
        await s!.settings({ language: null });
      }
    },
    90_000,
  );

  it("the project's Hub row shows no 'Hub can't see' line and no install link", async () => {
    if (skip()) return;
    githubDown = true;
    asked.length = 0;
    const p = await page();
    try {
      await signInPage(
        p,
        s!.stateDir,
        s!.base,
        "/?settings=distribution.hub_github&hub=installed",
      );
      await settledPane(p);
      await p.waitForSelector(`${ROW} [data-hubgh-access="error"]`);
      expect(asked).toContain("PUT /api/installs/self/projects");
      await openSettingRow(p, s!.base, "workspace.hub", { project: "north" });
      await settledPane(p);
      await p.waitForSelector('dialog[open] [data-entry="workspace.hub"]');
      expect(
        await p.$('dialog[open] [data-entry="workspace.hub|seen"]'),
      ).toBeNull();
      expect(
        await p.$('dialog[open] section[data-pane] a[href*="github.com/apps"]'),
      ).toBeNull();
    } finally {
      await p.context().close();
    }
  }, 90_000);

  it("the pages threw nothing", () => {
    expect(errors).toEqual([]);
  });
});
