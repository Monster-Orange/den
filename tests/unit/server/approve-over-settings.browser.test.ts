import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { denAuth } from "./helpers/den-auth.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-apset-")));
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
  );
  fs.writeFileSync(
    path.join(root, "config", "local", "user.yml"),
    'web:\n  github_client_id: ""\n',
  );
  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: stateDir,
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
    { timeoutMs: 60_000 },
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

async function ask(name: string): Promise<void> {
  const r = await fetch(`${base()}/api/approvals`, {
    method: "POST",
    headers: { "content-type": "application/json", ...denAuth(stateDir) },
    body: JSON.stringify({ action: "workspace_create", args: { name } }),
  });
  expect(r.status).toBe(202);
}

async function signedIn(width: number): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
  });
  const p = await ctx.newPage();
  await signInPage(p, stateDir, base());
  await p.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  return p;
}

async function holdSettings(p: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await p.route("**/settings/ui/settings-popup.js", async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

async function shot(p: Page, name: string): Promise<void> {
  const dir = process.env.DEN2213_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await p.screenshot({ path: path.join(dir, `${name}.png`) });
}

async function allowWorks(p: Page): Promise<void> {
  await p.click("#den-ap-allow", { timeout: 5_000 });
  await p.waitForFunction(
    () =>
      !(document.getElementById("den-ap-dlg") as HTMLDialogElement | null)
        ?.open,
    undefined,
    { timeout: 15_000 },
  );
}

describe("a held write's Allow while the Settings pop-up opens", () => {
  it.each([1280, 390])(
    "Settings opens after the approval (%i px): Allow is on top and works",
    async (width) => {
      if (!browser) return;
      const p = await signedIn(width);
      const release = await holdSettings(p);
      await ask(`after${width}`);
      await p.goto(`${base()}/?settings=access`, { waitUntil: "commit" });
      await p.waitForSelector("#den-ap-dlg[open]", { timeout: 15_000 });
      release();
      await p.waitForSelector("dialog#dn-settings[open]", { timeout: 15_000 });
      await shot(p, `allow-over-settings-${width}`);
      await allowWorks(p);
      await p.context().close();
    },
    90_000,
  );

  it("Settings opens first: Allow is on top and works", async () => {
    if (!browser) return;
    const p = await signedIn(1280);
    await p.goto(`${base()}/?settings=access`);
    await p.waitForSelector("dialog#dn-settings[open]", { timeout: 15_000 });
    await ask("first");
    await p.waitForSelector("#den-ap-dlg[open]", { timeout: 15_000 });
    await allowWorks(p);
    await p.context().close();
  }, 90_000);
});
