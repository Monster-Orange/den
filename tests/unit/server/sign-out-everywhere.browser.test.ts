import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { writeWebOwner } from "../../../src/sign-in/web-owner.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
const OWNER = { id: 4242, login: "octo-lead", name: "Odette Lead" };
let browser: Browser | null = null;
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-soe-")));
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
  );
  writeWebOwner(OWNER, stateDir);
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
    { timeoutMs: 40_000 },
  );
  server = started.server;
  port = started.port;
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server],
    after: () => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

const base = () => `http://localhost:${port}`;
const ROW = '[data-den-act="access.devices"]';
const SUBMIT = `form${ROW} button[type="submit"]`;
const ASK = 'dialog[data-dk-kind="confirm"][open]';

async function popUp(): Promise<{ p: Page; posts: string[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
  });
  await signIn(ctx, stateDir, base());
  const p = await ctx.newPage();
  const posts: string[] = [];
  p.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/web/logout"))
      posts.push(r.postData() ?? "");
  });
  await p.goto(`${base()}/?settings=access.devices`);
  await p.waitForSelector(SUBMIT, { timeout: 20_000 });
  return { p, posts };
}

describe("Sign out everywhere in the Settings pop-up", () => {
  it("asks first: Cancel posts nothing, Sign out everywhere posts once", async () => {
    if (!browser) return;
    const { p, posts } = await popUp();
    await p.click(SUBMIT);
    await p.waitForSelector(ASK, { timeout: 5_000 });
    await p.click(`${ASK} [data-dk="cancel"]`);
    await p.waitForFunction(
      (s) => !document.querySelector(s),
      ASK,
    );
    expect(posts).toEqual([]);
    await p.check(`form${ROW} input[name="rotate"]`, { force: true });
    await p.click(SUBMIT);
    await p.waitForSelector(ASK);
    const out = p.waitForResponse((r) => r.url().endsWith("/api/web/logout"));
    await p.click(`${ASK} [data-dk="ok"]`);
    await out;
    expect(posts.map((b) => JSON.parse(b))).toEqual([{ rotate: true }]);
    await p.context().close();
  }, 90_000);
  it("one click on Sign out everywhere, with no answer yet, signs nobody out", async () => {
    if (!browser) return;
    const { p, posts } = await popUp();
    await p.click(SUBMIT);
    await p.waitForSelector(ASK, { timeout: 5_000 });
    expect(posts).toEqual([]);
    expect(
      await p.evaluate(() =>
        fetch("/api/web/sessions", { cache: "no-store" }).then((r) => r.status),
      ),
    ).toBe(200);
    await p.context().close();
  }, 90_000);
});
