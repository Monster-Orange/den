import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { startDenServer, stopServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { WEB_SESSIONS_FILE } from "../../../src/sign-in/web-session.js";

const ENGINE = path.resolve(__dirname, "../../..");
const STREAM = "/api/service/logs?repo=shop&service=db&env=local";
let browser: Browser | null = null;
let tmp = "";
let root = "";
let stateDir = "";
let port = 0;
let server: ChildProcess | undefined;

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

async function start(): Promise<void> {
  const fixed = port;
  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_EDGE_DIR: path.join(tmp, "edge-state"),
        DEN_HOME: stateDir,
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
    { timeoutMs: 30_000, ...(fixed ? { pickPort: async () => fixed } : {}) },
  );
  server = started.server;
  port = started.port;
}

async function openStream(page: Page): Promise<void> {
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => "denShell" in window);
  await page.evaluate((url) => {
    const w = window as unknown as { __ticks: number; __es: EventSource };
    w.__ticks = 0;
    w.__es = new EventSource(url);
    w.__es.onmessage = (e) => {
      if (String(e.data).includes("tick")) w.__ticks++;
    };
  }, STREAM);
  await page.waitForFunction(
    () => (window as unknown as { __ticks: number }).__ticks > 0,
    null,
    {
      timeout: 20_000,
    },
  );
}

async function deliversAgain(page: Page, since: number): Promise<void> {
  await page.waitForFunction(
    (n) => (window as unknown as { __ticks: number }).__ticks > n,
    since,
    {
      timeout: 30_000,
    },
  );
}

const ticks = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __ticks: number }).__ticks);

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-stream-restart-")),
  );
  root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  const repo = path.join(tmp, "repos", "shop");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(path.join(root, "config", "den.yml"), "environments: [local]\n");
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    "shop:\n  gh: acme/shop\n",
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: default",
      "workspaces:",
      "  default:",
      "    services:",
      "      shop:",
      "        mode: dev-managed",
      `        path: ${repo}`,
      "",
    ].join("\n"),
  );
  write(
    path.join(repo, ".den.yml"),
    [
      "name: shop",
      "services:",
      "  db:",
      "    commands:",
      "      local:",
      '        up: "true"',
      "    logs:",
      "      local:",
      "        type: shell",
      '        cmd: "while :; do echo tick; sleep 1; done"',
      "",
    ].join("\n"),
  );
  await start();
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: server ? [server] : [],
    after: () => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

describe("a page's log stream across a Den restart", () => {
  it("a plain restart: the stream delivers again, with no reload", async () => {
    if (!browser) return;
    const ctx = await browser.newContext();
    await signIn(ctx, stateDir, `http://localhost:${port}`);
    const page = await ctx.newPage();
    await openStream(page);

    await stopServer(server);
    const before = await ticks(page);
    await start();
    await deliversAgain(page, before);
    await ctx.close();
  }, 120_000);

  it("the page's token is no longer the session's after it: the stream reopens once with the fresh token", async () => {
    if (!browser) return;
    const ctx = await browser.newContext();
    await signIn(ctx, stateDir, `http://localhost:${port}`);
    const page = await ctx.newPage();
    const refused: number[] = [];
    page.on("response", (r) => {
      if (r.url().includes("/api/service/logs") && r.status() === 403)
        refused.push(r.status());
    });
    await openStream(page);

    await stopServer(server);
    const file = path.join(stateDir, WEB_SESSIONS_FILE);
    const data = JSON.parse(fs.readFileSync(file, "utf-8")) as {
      sessions: Record<string, { csrf: string }>;
    };
    for (const rec of Object.values(data.sessions))
      rec.csrf = `${rec.csrf}-changed`;
    fs.writeFileSync(file, `${JSON.stringify(data)}\n`, { mode: 0o600 });
    const before = await ticks(page);
    await start();

    await deliversAgain(page, before);
    expect(refused.length).toBe(1);
    await ctx.close();
  }, 120_000);
});
