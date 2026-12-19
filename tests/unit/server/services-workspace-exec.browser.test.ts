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
    "shop:\n  gh: acme/shop\nbank:\n  gh: acme/bank\ncfg:\n  gh: acme/cfg\nbroken:\n  gh: acme/broken\n",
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
  for (const url of ["/services", "/test-runs#services"])
    it(`${url}: the buttons work again once it has started, and Stop stops it`, async () => {
      if (!browser) return;
      const { p, execs } = await open(url);
      const button = (repo: string, cmd: string) =>
        p.locator(`.cmd-btn[data-repo="${repo}"][data-cmd="${cmd}"]`);
      await button("bank", "up").click();
      await button("shop", "setup").click({ timeout: 10_000 });
      expect(await runOutput(p)).toContain("shop-setup-ran");
      await button("bank", "down").click({ timeout: 10_000 });
      await p.waitForFunction(
        () =>
          document.querySelector<HTMLButtonElement>(
            '.cmd-btn[data-repo="bank"][data-cmd="up"]',
          )?.disabled === false,
        undefined,
        { timeout: 20_000 },
      );
      expect(execs.map((q) => new URLSearchParams(q).get("cmd"))).toEqual([
        "up",
        "setup",
        "down",
      ]);
      await p.context().close();
    }, 60_000);

  it("a start that fails at once says so and gives the buttons back", async () => {
    if (!browser) return;
    for (const url of ["/services", "/test-runs#services"]) {
      const { p } = await open(url);
      const button = p.locator('.cmd-btn[data-repo="broken"][data-cmd="up"]');
      await button.click();
      await p.waitForFunction(
        () =>
          /[Ff]ailed in/.test(
            (
              window as unknown as {
                denShell: { runs: { text: () => string } };
              }
            ).denShell.runs.text(),
          ),
        undefined,
        { timeout: 15_000 },
      );
      expect(await button.isEnabled()).toBe(true);
      await p.context().close();
    }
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
