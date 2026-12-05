import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
} from "@jest/globals";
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
import { enText } from "./helpers/en-catalog.js";

const ENGINE = path.resolve(__dirname, "../../..");
const EDGE = "den.acme.localhost";
let browser: Browser | null = null;
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium, {
      args: [`--host-resolver-rules=MAP ${EDGE} 127.0.0.1`],
    });
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-d67-")));
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      "  tls: none",
      "",
    ].join("\n"),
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
        DEN_EDGE_DIR: path.join(tmp, "edge-state"),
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
const local = () => `http://localhost:${port}`;
const edge = () => `http://${EDGE}:${port}`;

let left: { pages: Page[]; held: string[] } = { pages: [], held: [] };

async function open(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  left.pages.push(p);
  return p;
}

async function ask(action: string, args: unknown): Promise<string> {
  const r = await fetch(`${local()}/api/approvals`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...denAuth(stateDir),
    },
    body: JSON.stringify({ action, args }),
  });
  expect(r.status).toBe(202);
  const id = ((await r.json()) as { id: string }).id;
  left.held.push(id);
  return id;
}

afterEach(async () => {
  const { pages, held } = left;
  left = { pages: [], held: [] };
  await Promise.all(
    pages.map((p) =>
      p
        .context()
        .close()
        .catch(() => {}),
    ),
  );
  await Promise.all(
    held.map((id) =>
      fetch(`${local()}/api/approvals/${id}/withdraw`, {
        method: "POST",
        headers: { "content-type": "application/json", ...denAuth(stateDir) },
        body: "{}",
      }).catch(() => undefined),
    ),
  );
});

const workspaces = async () =>
  Object.keys(
    (
      (await (await fetch(`${local()}/api/workspaces`)).json()) as {
        workspaces?: Record<string, unknown>;
      }
    ).workspaces ?? {},
  );

async function typeCodeIn(a: Page, code: string): Promise<void> {
  await a.waitForSelector("#den-pair-dlg[open]", { timeout: 15_000 });
  expect(await a.textContent("#den-pair-dlg")).not.toContain(code);
  await a.fill("#den-pair-code-in", "");
  expect(await a.isDisabled("#den-pair-allow")).toBe(true);
  await a.fill("#den-pair-code-in", code.toLowerCase());
  expect(await a.isDisabled("#den-pair-allow")).toBe(false);
}
async function allowFrom(a: Page, code: string): Promise<void> {
  await typeCodeIn(a, code);
  expect(await a.textContent("#den-pair-dlg-h")).toBe(enText("pair.title"));
  await a.click("#den-pair-allow");
  await a.waitForFunction(
    () =>
      !(document.getElementById("den-pair-dlg") as HTMLDialogElement | null)
        ?.open,
  );
}

async function codeOn(b: Page): Promise<string> {
  await b.waitForSelector("#den-pair-start, #den-pair-code");

  if (await b.$("#den-pair-start")) await b.click("#den-pair-start");
  await b.waitForSelector("#den-pair-code", { timeout: 15_000 });
  expect(await b.isVisible("#den-pair-browser")).toBe(true);
  expect(await b.isVisible("#den-pair-cmd")).toBe(false);
  return ((await b.textContent("#den-pair-code")) ?? "").trim();
}

describe("D67: approve from another computer, in browsers only", () => {
  it("a signed-in browser allows the other one in, then its held write", async () => {
    if (skip()) return;
    const a = await open();
    await signInPage(a, stateDir, local());
    await a.waitForFunction(
      () => localStorage.getItem("den.approveKey")?.length === 43,
    );
    await a.goto(`${local()}/settings`);

    const b = await open();
    const r = await b.goto(`${edge()}/settings`);
    expect(r?.status()).toBe(401);
    const first = await codeOn(b);
    expect(first).toMatch(/^[0-9A-Z]{3}-[0-9A-Z]{3}$/);
    await allowFrom(a, first);
    await b.waitForURL(`${edge()}/settings`, { timeout: 15_000 });
    await b.waitForFunction(
      () => localStorage.getItem("den.approveKey")?.length === 43,
    );

    for (let i = 0; ; i++) {
      try {
        await b.goto(`${edge()}/?settings=access`);
        break;
      } catch (e) {
        if (i >= 2 || !/interrupted by another navigation/.test(String(e)))
          throw e;
        await b.waitForLoadState("load");
      }
    }
    await b.evaluate(() => localStorage.removeItem("den.approveKey"));
    await b.reload();
    await b
      .waitForFunction(
        () => {
          const d = document.querySelector<HTMLElement>(
            "dialog#dn-settings[open]",
          );
          return (
            !!d &&
            new URLSearchParams(location.search).get("settings") ===
              d.dataset.dnCurrent
          );
        },
        undefined,
        { timeout: 15_000 },
      )
      .catch(async (err: Error) => {
        const at = await b.evaluate(() => ({
          url: location.href,
          pane:
            document.querySelector<HTMLElement>("dialog#dn-settings")?.dataset
              .dnCurrent ?? null,
          open: !!document.querySelector("dialog#dn-settings[open]"),
        }));
        throw new Error(`${err.message} ${JSON.stringify(at)}`);
      });
    const id = await ask("workspace_create", { name: "far" });
    await a.waitForSelector("#den-ap-dlg[open]", { timeout: 15_000 });
    await a.click("#den-ap-later");

    const banner = '[data-banner="approvals"]';
    await b.waitForSelector(banner, { timeout: 15_000 });
    const says = (await b.textContent(banner)) ?? "";
    expect(says).toMatch(/sign in on this browser/i);
    expect(says).not.toMatch(/web login|web approve|\bden\b /);
    const at = b.url();
    await b.click(`${banner} button`);
    await b.waitForURL(/\/signin\?again=1/, { timeout: 15_000 });
    const second = await codeOn(b);
    expect(second).not.toBe(first);
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const SETTINGS = "**/settings/ui/settings-popup.js";
    await b.route(SETTINGS, async (route) => {
      await held;
      await route.continue();
    });
    await allowFrom(a, second);

    await b.waitForURL(at, { timeout: 15_000 }).catch(async () => {
      const pane = await b.evaluate(
        () =>
          document.querySelector<HTMLElement>("dialog#dn-settings")?.dataset
            .dnCurrent ?? null,
      );
      expect({ url: b.url(), pane }).toEqual({ url: at, pane });
    });
    await b.waitForSelector("#den-ap-dlg[open]", { timeout: 15_000 });
    release();
    await b.waitForSelector("dialog#dn-settings[open]", { timeout: 15_000 });
    await b.unroute(SETTINGS);
    expect(await b.textContent("#den-ap-what")).toBe(
      'Create the project "far"',
    );
    await b.click("#den-ap-allow");
    await b.waitForFunction(
      () =>
        !(document.getElementById("den-ap-dlg") as HTMLDialogElement | null)
          ?.open,
      undefined,
      { timeout: 15_000 },
    );
    expect(await workspaces()).toContain("far");
    expect(id).toBeTruthy();
    await a.context().close();
    await b.context().close();
  }, 120_000);

  it("#320: Allow on a code that has ended does nothing and says so; no new session", async () => {
    if (skip()) return;
    const a = await open();
    await signInPage(a, stateDir, local());
    await a.waitForFunction(
      () => localStorage.getItem("den.approveKey")?.length === 43,
    );
    await a.goto(`${local()}/settings`);
    const b = await open();
    expect((await b.goto(`${edge()}/settings`))?.status()).toBe(401);
    const code = await codeOn(b);
    await typeCodeIn(a, code);
    const q = await a.context().newPage();
    await q.goto(`${local()}/api/session`);
    const getJson = <T>(url: string) =>
      q.evaluate(
        (u) =>
          fetch("/api/session", { cache: "no-store" })
            .then((r) => r.json())
            .then((me) =>
              fetch(u, {
                cache: "no-store",
                headers: { "x-den-csrf": String(me.csrf ?? "") },
              }),
            )
            .then((r) => r.json()),
        url,
      ) as Promise<T>;
    const waitingNow = async () =>
      (await getJson<{ waiting: unknown[] }>("/api/web/waiting")).waiting
        .length;
    const sessions = async () =>
      (await getJson<{ sessions: unknown[] }>("/api/web/sessions")).sessions
        .length;
    expect(await waitingNow()).toBe(1);
    const stale = await q.evaluate(() =>
      fetch("/api/web/waiting", { cache: "no-store" }).then((r) => r.text()),
    );
    await a.route(`${local()}/api/web/waiting`, (r) =>
      r.fulfill({ contentType: "application/json", body: stale }),
    );
    await b.goto("about:blank");
    for (let i = 0; i < 50 && (await waitingNow()) > 0; i++)
      await q.waitForTimeout(200);
    expect(await waitingNow()).toBe(0);
    const before = await sessions();
    await a.click("#den-pair-allow");
    await a.waitForSelector("#den-pair-err:not([hidden])");
    expect(await a.textContent("#den-pair-err")).toBe(
      enText("pair.ended"),
    );
    expect(await a.isVisible("#den-pair-allow")).toBe(false);
    expect(await a.isVisible("#den-pair-deny")).toBe(false);
    expect(await sessions()).toBe(before);
    await a.click("#den-pair-later");
    await a.context().close();
    await b.context().close();
  }, 120_000);

  it("0.4.71: a browser on this machine with no session: one line and Sign in; its code's Allow says it is this computer, via localhost", async () => {
    if (skip()) return;
    const a = await open();
    await signInPage(a, stateDir, local());
    await a.waitForFunction(
      () => localStorage.getItem("den.approveKey")?.length === 43,
    );
    await a.goto(`${local()}/settings`);
    const b = await open();
    expect((await b.goto(`${local()}/settings`))?.status()).toBe(200);
    const line = b.locator('[data-banner="signin"]');
    await line.waitFor({ timeout: 15_000 });
    expect(await line.textContent()).toContain(enText("shell.signin.line"));
    await line.getByRole("button", { name: "Sign in" }).click();
    await b.waitForURL(/\/signin\?next=/);
    expect(await b.textContent("#den-signin-where")).toContain(
      "runs on this computer",
    );
    expect(await b.isVisible("#den-signin-cmd")).toBe(false);
    const code = await codeOn(b);
    await typeCodeIn(a, code);
    expect(await a.textContent("#den-pair-what")).toContain(
      enText("pair.local"),
    );
    expect(await a.textContent("#den-pair-what")).not.toContain("127.0.0.1");
    await allowFrom(a, code);
    await b.waitForURL(`${local()}/?settings=general`, { timeout: 15_000 });
    await b.waitForFunction(
      () => !document.querySelector('[data-banner="signin"]'),
    );
    const wrote = await b.evaluate(() =>
      (
        window as unknown as {
          denShell: {
            api(m: string, u: string, b: unknown): Promise<unknown>;
          };
        }
      ).denShell
        .api("POST", "/api/notifications/read", { all: true })
        .then(
          () => "ok",
          (e: { status?: number }) => String(e?.status),
        ),
    );
    expect(wrote).toBe("ok");
    await a.context().close();
    await b.context().close();
  }, 120_000);

  it("raised no page errors", () => {
    expect(errors).toEqual([]);
  });
});
