import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { enText } from "./helpers/en-catalog.js";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp = "";
let port = 0;
let server: ChildProcess;
let browser: Browser | null = null;
let latest = "";

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const manifest = (name: string) =>
  [
    `name: ${name}`,
    "services:",
    `  ${name}:`,
    "    commands:",
    "      local:",
    `        setup: "echo ${name}-setup-ran"`,
    "        up: sleep 90",
    "",
  ].join("\n");

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-svcws-")));
  const root = path.join(tmp, "dist");
  const repos = path.join(tmp, "repos");
  fs.cpSync(path.join(ENGINE, "examples", "distribution"), root, {
    recursive: true,
  });
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    "shop:\n  gh: acme/shop\nbank:\n  gh: acme/bank\ncfg:\n  gh: acme/cfg\nbroken:\n  gh: acme/broken\nhandoff:\n  gh: acme/handoff\nrelay:\n  gh: acme/relay\n",
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [north, south]",
      "focus: north",
      "workspaces:",
      "  north:",
      "    services:",
      "      shop:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "shop")}`,
      "  south:",
      "    services:",
      "      bank:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "bank")}`,
      "      cfg:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "cfg")}`,
      "      broken:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "broken")}`,
      "      handoff:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "handoff")}`,
      "      relay:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "relay")}`,
      "",
    ].join("\n"),
  );
  write(path.join(repos, "shop", ".acme.yml"), manifest("shop"));
  write(path.join(repos, "bank", ".acme.yml"), manifest("bank"));
  write(path.join(repos, "cfg", ".acme.yml"), "name: cfg\nservices: {}\n");
  write(
    path.join(repos, "broken", ".acme.yml"),
    manifest("broken").replace("up: sleep 90", "up: exit 3"),
  );
  for (const name of ["handoff", "relay"])
    write(
      path.join(repos, name, ".acme.yml"),
      manifest(name).replace("up: sleep 90", "up: exit 0"),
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
        ACME_HOME: path.join(tmp, "home", ".acme"),
        DEN_HOME: path.join(tmp, "home", ".den"),
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        ACME_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
  );
  server = started.server;
  port = started.port;
  latest =
    (
      (await (
        await fetch(`http://localhost:${port}/api/changelog`, {
          headers: { Connection: "close" },
        })
      ).json()) as { version: string }[]
    )[0]?.version ?? "";
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server],
    after: () => fs.rmSync(tmp, { recursive: true, force: true }),
  });
});

async function open(url: string): Promise<{ p: Page; execs: string[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 800 },
  });
  await signIn(
    ctx,
    path.join(tmp, "home", ".acme"),
    `http://localhost:${port}`,
  );
  await ctx.addInitScript((v) => {
    try {
      localStorage.setItem("acme-changelog-seen", v);
    } catch {
      /* empty */
    }
  }, latest);
  const p = await ctx.newPage();
  const execs: string[] = [];
  p.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname === "/api/service/exec") execs.push(u.search);
  });
  await p.goto(`http://localhost:${port}${url}`);
  return { p, execs };
}

async function runOutput(p: Page): Promise<string> {
  await p.waitForFunction(
    () =>
      /(Done|done|Failed|failed) in/.test(
        (
          window as unknown as { denShell: { runs: { text: () => string } } }
        ).denShell.runs.text(),
      ),
    undefined,
    { timeout: 20_000 },
  );
  return p.evaluate(() =>
    (
      window as unknown as { denShell: { runs: { text: () => string } } }
    ).denShell.runs.text(),
  );
}

describe("starting a service that keeps running (issue 2451)", () => {
  const button = (p: Page, repo: string, cmd: string) =>
    p.locator(`button[data-repo="${repo}"][data-cmd="${cmd}"]`);
  const pages = [
    { url: "/services", kept: "bank", other: "shop", handed: "handoff" },
    {
      url: "/test-runs#services",
      kept: "shop",
      other: "bank",
      handed: "relay",
    },
  ];

  for (const { url, kept, other } of pages)
    it(`${url}: the buttons work again once it has started, and Stop stops it`, async () => {
      if (!browser) return;
      const { p, execs } = await open(url);
      await button(p, kept, "up").click();
      await button(p, other, "setup").click({ timeout: 10_000 });
      expect(await runOutput(p)).toContain(`${other}-setup-ran`);
      await button(p, kept, "down").click({ timeout: 10_000 });
      await button(p, kept, "up").click({ timeout: 20_000, trial: true });
      expect(execs.map((q) => new URLSearchParams(q).get("cmd"))).toEqual([
        "up",
        "setup",
        "down",
      ]);
      await p.context().close();
    }, 60_000);

  for (const { url } of pages)
    it(`${url}: a start that fails at once says so and gives the buttons back`, async () => {
      if (!browser) return;
      const { p } = await open(url);
      await button(p, "broken", "up").click();
      await p.waitForFunction(
        (said) =>
          (
            window as unknown as { denShell: { runs: { text: () => string } } }
          ).denShell.runs
            .text()
            .includes(said),
        enText("svc.failed").replace("{time}", "").trim(),
        { timeout: 15_000 },
      );
      expect(await button(p, "broken", "up").isEnabled()).toBe(true);
      await p.context().close();
    }, 60_000);

  const dot = (p: Page, url: string, repo: string) =>
    p.locator(`#${url === "/services" ? "dot" : "svc-dot"}-${repo}-${repo}`);
  const dotStates = async (p: Page, url: string, repo: string) =>
    ((await dot(p, url, repo).getAttribute("class")) ?? "")
      .split(/\s+/)
      .filter((c) => c && c !== "dot");
  const noRunRunning = (p: Page) =>
    p.waitForFunction(
      () =>
        (
          window as unknown as {
            denShell: { runs: { running: () => number } };
          }
        ).denShell.runs.running() === 0,
      undefined,
      { timeout: 15_000 },
    );

  for (const { url, handed } of pages)
    it(`${url}: a start command that exits 0 leaves the buttons usable and no failure (issue 3218)`, async () => {
      if (!browser) return;
      const { p } = await open(url);
      await button(p, handed, "up").click();
      await noRunRunning(p);
      expect(await button(p, handed, "up").isEnabled()).toBe(true);
      expect(await button(p, "bank", "setup").isEnabled()).toBe(true);
      expect(await dotStates(p, url, handed)).toEqual([]);
      const out = await p.evaluate(() =>
        (
          window as unknown as { denShell: { runs: { text: () => string } } }
        ).denShell.runs.text(),
      );
      expect(out).not.toContain(
        enText("svc.failed").split("{time}")[0]!.trim(),
      );
      await p.context().close();
    }, 60_000);

  for (const { url } of pages)
    it(`${url}: a stream that drops after "started" keeps the buttons usable and says nothing of the service (issue 3218)`, async () => {
      if (!browser) return;
      const { p, execs } = await open(url);
      await p.route("**/api/service/exec**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: 'data: {"type":"started","detached":true}\n\n',
        }),
      );
      await button(p, "bank", "up").click();
      await noRunRunning(p);
      expect(await button(p, "bank", "up").isEnabled()).toBe(true);
      expect(await button(p, "shop", "setup").isEnabled()).toBe(true);
      const states = await dotStates(p, url, "bank");
      expect(states).not.toContain("err");
      expect(states).not.toContain("ok");
      expect(execs).toHaveLength(1);
      if (url === "/services") {
        await p.evaluate(() =>
          document.dispatchEvent(
            new CustomEvent("acme:health-update", {
              detail: [{ repo: "bank", service: "bank", ok: true }],
            }),
          ),
        );
        expect(await dotStates(p, url, "bank")).toEqual(["ok"]);
      } else {
        // No health check feeds this page's dots, so none may stay "running".
        expect(states).toEqual([]);
      }
      await p.context().close();
    }, 60_000);
});

describe("a service's command runs in its own workspace", () => {
  it("the Services page: bank's setup runs in south, the focus's shop in north", async () => {
    if (!browser) return;
    const { p, execs } = await open("/services");
    const bank = '.cmd-btn[data-repo="bank"][data-cmd="setup"]';
    await p.waitForSelector(bank);
    expect(await p.getAttribute(bank, "data-workspace")).toBe("south");
    expect(
      await p.getAttribute(
        '.cmd-btn[data-repo="shop"][data-cmd="setup"]',
        "data-workspace",
      ),
    ).toBe("north");
    await p.click(bank);
    const out = await runOutput(p);
    expect(out).toContain("bank-setup-ran");
    expect(out).not.toMatch(/not found/);
    expect(new URLSearchParams(execs[0]).get("workspace")).toBe("south");
    await p.context().close();
  }, 60_000);

  it("issue 277: a repo that runs nothing shows 'no runtime', with nothing to run, on the Services and project pages", async () => {
    if (!browser) return;
    const { p } = await open("/services");
    const card = p
      .locator(".service-card")
      .filter({ has: p.locator('[data-svpanel-open="cfg"]') });
    await card.waitFor();
    await expect(card.locator(".badge.no-runtime").textContent()).resolves.toBe(
      "no runtime",
    );
    expect(await card.locator(".cmd-row").textContent()).toMatch(
      /runs nothing: nothing to start or health-check/,
    );
    expect(await card.locator(".cmd-btn").count()).toBe(0);
    await p.context().close();

    const pj = await open("/local-dev?ws=south");
    const cell = '#repo-table tr.repo[data-repo="cfg"] .tbl-health';
    await pj.p.waitForSelector(cell);
    await pj.p.waitForFunction(
      (sel) =>
        /no runtime/.test(document.querySelector(sel)?.textContent ?? ""),
      cell,
      { timeout: 20_000 },
    );
    const text = await pj.p.textContent(cell);
    expect(text).not.toMatch(/checking|down|healthy/);
    expect(
      await pj.p.locator(`${cell} .den-dot`).getAttribute("class"),
    ).toContain("off");
    await pj.p.context().close();
  }, 60_000);

  it("the tests page's services view: the same", async () => {
    if (!browser) return;
    const { p, execs } = await open("/test-runs#services");
    const bank = '.cmd-btn[data-repo="bank"][data-cmd="setup"]';
    await p.waitForSelector(bank);
    await p.click(bank);
    const out = await runOutput(p);
    expect(out).toContain("bank-setup-ran");
    expect(new URLSearchParams(execs[0]).get("workspace")).toBe("south");
    await p.context().close();
  }, 60_000);
});
