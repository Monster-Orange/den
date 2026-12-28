import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  bindActorSession,
  mintActorToken,
} from "../../../src/sign-in/actor-token.js";
import { writeRecord } from "../../../src/shared/agents/records.js";
import { sessionPaths } from "../../../src/sessions/paths.js";

const ENGINE = path.resolve(__dirname, "../../..");
let browser: Browser | null = null;
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;

function write(file: string, content: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-exec-card-")),
  );
  const root = path.join(tmp, "den");
  const repos = path.join(tmp, "repos");
  stateDir = path.join(tmp, "home", ".den");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    "environments: [local]\ngithub_org: acme\nedge:\n  org: acme\n  domain: acme.localhost\n  publish: false\n  tls: none\ndefaults:\n  workspaces:\n    shop-project:\n      repos: [shop]\n",
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    "shop:\n  gh: acme/shop\n",
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    `active: [shop-project]\nfocus: shop-project\nworkspaces:\n  shop-project:\n    services:\n      shop:\n        mode: dev-managed\n        path: ${path.join(repos, "shop")}\n`,
  );
  write(
    path.join(repos, "shop", ".den.yml"),
    "name: shop\ncompose:\n  routes: { app: web:80 }\nservices:\n  shop:\n    health:\n      local: { type: http, url: 'http://127.0.0.1:9/health' }\n",
  );
  write(path.join(repos, "shop", "docker-compose.yml"), "services: {}\n");
  write(
    path.join(tmp, "bin", "docker"),
    `#!/bin/sh
case "$*" in
  *"status=running"*) echo c0ffee ;;
  *" exec "*fail*) echo "migration 0042 did not apply" >&2; exit 1 ;;
  *" exec "*) sleep 30 ;;
  *" config "*|*" config") echo '{"name":"shop","services":{"web":{}}}' ;;
esac
`,
    0o755,
  );
  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${path.join(tmp, "bin")}:${process.env.PATH}`,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: stateDir,
        DEN_EDGE_DIR: path.join(tmp, "edge"),
        DEN_DAEMONS_FILE: path.join(tmp, "daemons.json"),
        DEN_GATE_DIR: path.join(tmp, "gate"),
        DEN_STACK_WORKSPACE: "",
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
    { timeoutMs: 60_000 },
  );
  server = started.server;
  port = started.port;
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server],
    after: () => fs.rmSync(tmp, { recursive: true, force: true }),
  });
});

const base = () => `http://localhost:${port}`;
let token = "";

function agentToken(): string {
  if (token) return token;
  const dir = sessionPaths(stateDir).dir;
  write(path.join(dir, "s-live.json"), JSON.stringify({ pid: process.pid }));
  writeRecord(stateDir, {
    id: "shop-builder",
    persona: "builder",
    runtime: "den-claude",
    cwd: "/",
    workspace: "shop-project",
    session: { backend: "den-pty", id: "s-live" },
    sessionName: "den-shop-project:shop-builder",
    startedAt: "2026-12-23T09:00:00.000Z",
    permission: "auto",
  });
  const t = mintActorToken(stateDir, {
    agentId: "shop-builder",
    workspace: "shop-project",
    sessionName: "den-shop-project:shop-builder",
  });
  bindActorSession(stateDir, t.key, "s-live");
  return (token = t.token);
}

async function ask(argv: string[]): Promise<string> {
  const r = await fetch(`${base()}/api/approvals`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${agentToken()}`,
    },
    body: JSON.stringify({
      action: "service_exec",
      args: { stack: "shop", service: "web", argv, workspace: "shop-project" },
    }),
  });
  const body = await r.text();
  expect(`${r.status} ${body}`).toContain("202");
  return (JSON.parse(body) as { id: string }).id;
}

async function page(
  viewport = { width: 1440, height: 900 },
): Promise<Page> {
  const ctx = await browser!.newContext({ viewport });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    new MutationObserver(() =>
      document.getElementById("cl-overlay")?.remove(),
    ).observe(document, { childList: true, subtree: true });
  });
  await signInPage(p, stateDir, base());
  await p.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  await p.goto(`${base()}/`);
  return p;
}

const open = (p: Page) =>
  p.waitForSelector("#den-ap-dlg[open]", { timeout: 20_000 });

describe("the Allow card for one command in a service (issue 2178)", () => {
  it("opens with the command in view, and Review still hides and shows it", async () => {
    if (!browser) return;
    const p = await page();
    await ask(["python", "manage.py", "reset_password"]);
    await open(p);
    const det = p.locator("#den-ap-det");
    const review = p.locator("#den-ap-review");
    await det.waitFor({ state: "visible" });
    expect(await det.textContent()).toContain('"reset_password"');
    expect(await review.getAttribute("aria-expanded")).toBe("true");
    await review.click();
    expect(await det.isVisible()).toBe(false);
    await review.click();
    expect(await det.isVisible()).toBe(true);
    await p.click("#den-ap-deny");
    await p.context().close();
  }, 90_000);

  it("keeps a gap under the details box and fades a command that goes on", async () => {
    if (!browser) return;
    const p = await page({ width: 390, height: 844 });
    const det = p.locator("#den-ap-det");
    const cue = () =>
      det.evaluate((el) => ({
        more: el.classList.contains("den-more"),
        masked: getComputedStyle(el).maskImage !== "none",
        gap:
          document.getElementById("den-ap-waits")!.getBoundingClientRect().top -
          el.getBoundingClientRect().bottom,
      }));

    await ask(["python", "manage.py", "load", "x".repeat(1400)]);
    await open(p);
    await det.waitFor({ state: "visible" });
    await p.waitForSelector("#den-ap-det.den-more", { timeout: 5_000 });
    expect(await cue()).toMatchObject({ more: true, masked: true });
    expect((await cue()).gap).toBeGreaterThanOrEqual(12);
    await det.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await p.waitForSelector("#den-ap-det:not(.den-more)", { timeout: 5_000 });
    expect(await cue()).toMatchObject({ more: false, masked: false });
    await p.click("#den-ap-deny");
    await p.waitForSelector("#den-ap-dlg[open]", { state: "hidden" });

    await ask(["python", "manage.py", "check"]);
    await open(p);
    await det.waitFor({ state: "visible" });
    expect(await cue()).toMatchObject({ more: false, masked: false });
    await p.click("#den-ap-deny");
    await p.context().close();
  }, 90_000);

  it("a run that fails shows a red dot in the bell", async () => {
    if (!browser) return;
    const p = await page();
    await ask(["python", "manage.py", "migrate", "fail"]);
    await open(p);
    await p.click("#den-ap-allow");
    await p.waitForSelector("#den-ap-dlg[open]", { state: "hidden" });
    const row = p.locator('[data-kind="service"]', { hasText: "shop/web" });
    await p.waitForFunction(async () =>
      (await (await fetch("/api/notifications")).text()).includes(
        "bell.m.heldRanFailed",
      ),
    );
    await p.reload();
    await p.click("#den-bell");
    await p.click('[data-bell="updates"]', { timeout: 20_000 });
    await row.waitFor();
    expect(await row.locator('[data-tone="bad"]').count()).toBe(1);
    await p.context().close();
  }, 90_000);

  it("the bell's own row opens with the command in view, and Hide stays when the bell redraws", async () => {
    if (!browser) return;
    const p = await page();
    const id = await ask(["python", "manage.py", "clear_cache"]);
    await open(p);
    await p.click("#den-ap-later");
    await p.click("#den-bell");
    const row = p.locator(`[data-ap-row="${id}"]`);
    const det = row.locator("[data-ap-det]");
    await det.waitFor({ state: "visible" });
    expect(await det.textContent()).toContain('"clear_cache"');
    await row.locator('[data-bell="review"]').click();
    await det.waitFor({ state: "hidden" });
    const next = await ask(["python", "manage.py", "check"]);
    await p.locator(`[data-ap-row="${next}"]`).waitFor({ state: "attached" });
    expect(await det.isHidden()).toBe(true);
    expect(
      await p.locator(`[data-ap-row="${next}"] [data-ap-det]`).isHidden(),
    ).toBe(false);
  }, 90_000);
});
