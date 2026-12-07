import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Locator, Page } from "playwright";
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
const errors: string[] = [];
const seen: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-bellap-")));
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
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

const skip = () => !browser;
const closed = (p: Page) =>
  p.waitForFunction(
    () =>
      !(document.getElementById("den-ap-dlg") as HTMLDialogElement | null)
        ?.open,
    undefined,
    { timeout: 15_000 },
  );
const base = () => `http://localhost:${port}`;

const tickets = new Map<string, string>();

async function ask(
  action: string,
  args: unknown,
  note?: string,
): Promise<string> {
  const r = await fetch(`${base()}/api/approvals`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...denAuth(stateDir),
    },
    body: JSON.stringify({ action, args, ...(note ? { note } : {}) }),
  });
  expect(r.status).toBe(202);
  const a = (await r.json()) as { id: string; ticket: string };
  tickets.set(a.id, a.ticket);
  return a.id;
}
const stateOf = async (id: string) =>
  (
    (await (
      await fetch(`${base()}/api/approvals/${id}`, {
        headers: { "x-den-approval-ticket": tickets.get(id) ?? "" },
      })
    ).json()) as {
      state: string;
    }
  ).state;
const workspaces = async () =>
  Object.keys(
    (
      (await (await fetch(`${base()}/api/workspaces`)).json()) as {
        workspaces?: Record<string, unknown>;
      }
    ).workspaces ?? {},
  );

async function noErrors(p: Page): Promise<void> {
  if (errors.length === 0) return;
  const state = await p
    .evaluate(() => ({
      url: location.href,
      openDialogs: [...document.querySelectorAll("dialog[open]")].map(
        (d) => d.id || d.tagName,
      ),
    }))
    .catch((x) => ({ evaluateFailed: String(x) }));
  const sessions = await fetch(`${base()}/api/sessions`, {
    headers: denAuth(stateDir),
  })
    .then(async (r) =>
      (
        (await r.json()) as {
          sessions?: { id: string; state?: string; agent?: string }[];
        }
      ).sessions?.map((x) => ({ id: x.id, state: x.state, agent: x.agent })),
    )
    .catch((x) => String(x));
  console.warn(
    `console errors in the bell page (issue 2224): ${JSON.stringify({ errors, state, sessions, seen: seen.slice(-60) }, null, 1)}`,
  );
  expect(errors).toEqual([]);
}

async function page(signIn: boolean): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const p = await ctx.newPage();
  const at = Date.now();
  const note = (m: string) => seen.push(`${Date.now() - at} ms ${m}`);
  p.on("websocket", (w) => note(`websocket ${new URL(w.url()).pathname}`));
  p.on("response", (r) => {
    if (r.status() >= 400)
      note(`response ${r.status()} ${new URL(r.url()).pathname}`);
  });
  p.on("framenavigated", (f) => {
    if (f === p.mainFrame()) note(`navigated ${new URL(f.url()).pathname}`);
  });
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("console", (m) => {
    if (m.type() !== "error") return;
    if (
      !signIn &&
      m.text() ===
        "Failed to load resource: the server responded with a status of 401 (Unauthorized)"
    )
      return;
    errors.push(`console: ${m.text()}`);
  });
  if (signIn) {
    await signInPage(p, stateDir, base());
    await p.waitForFunction(
      () => localStorage.getItem("den.approveKey")?.length === 43,
    );
  }
  await p.goto(`${base()}/`);
  return p;
}

async function decide(p: Page, row: Locator, which: "allow" | "deny") {
  const answered = p.waitForResponse(
    (r) => r.url().includes("/decide") && r.request().method() === "POST",
    { timeout: 15_000 },
  );
  await row.locator(`[data-bell="${which}"]`).click();
  expect((await answered).status()).toBe(200);
}

async function bellRow(p: Page, id: string) {
  await p.waitForSelector("#den-ap-dlg[open]", { timeout: 15_000 });
  await p.click("#den-ap-later");
  await closed(p);
  await p.click("#den-bell");
  const row = p.locator(`[data-ap-row="${id}"]`);
  await row.waitFor({ timeout: 15_000 });
  return row;
}

describe("the bell's Allow and Deny (issue 746)", () => {
  it("Allow in the bell runs the held write once", async () => {
    if (skip()) return;
    const p = await page(true);
    const id = await ask("workspace_create", { name: "bellweb" });
    const row = await bellRow(p, id);
    await decide(p, row, "allow");
    expect(await stateOf(id)).toBe("done");
    expect(await workspaces()).toContain("bellweb");
    await noErrors(p);
    await p.context().close();
  }, 90_000);

  it("Deny in the bell runs nothing", async () => {
    if (skip()) return;
    const p = await page(true);
    const id = await ask("workspace_create", { name: "bellnope" });
    const row = await bellRow(p, id);
    await decide(p, row, "deny");
    expect(await stateOf(id)).toBe("denied");
    expect(await workspaces()).not.toContain("bellnope");
    await noErrors(p);
    await p.context().close();
  }, 90_000);
});
