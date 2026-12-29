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
import { worktreeCard } from "../../../src/approvals/worktree-run-held.js";

const ENGINE = path.resolve(__dirname, "../../..");
let browser: Browser | null = null;
let tmp = "";
let stateDir = "";
let base = "";
let server: ChildProcess;

beforeAll(async () => {
  asked = await askedApproval();
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-wtcard-")));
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
  base = `http://localhost:${started.port}`;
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

const key = (k: string, vars?: Record<string, string>) => ({
  key: `ap.det.service_try.${k}`,
  ...(vars ? { vars } : {}),
});
const folder = "/Users/someone/code/shop-worktrees/w-42-new-total";
async function askedApproval() {
  const { card } = await worktreeCard(
    {
      target: async () => ({
        ok: true,
        address: "shop/web",
        workspace: "p",
        dir: folder,
        branch: "w/42-new-total",
        command: "npm run dev",
        secrets: "",
        url: "https://web.shop.example.test",
        mainRunning: true,
      }),
      start: async () => null,
    },
    { service: "shop/web", worktree: folder },
    { agent: "a-1", project: "p" },
  );
  if (!card.ok) throw new Error(card.error);
  return {
    id: "abcdefgh12345678",
    action: "service_try",
    summary: card.summary,
    agent: "a-1",
    params: card.params,
    details: ["1", "2", "3", "4", "5", "6", "7"],
    detailKeys: [
      key("folder", { folder }),
      key("branch", { branch: "w/42-new-total" }),
      key("command", { command: "npm run dev" }),
      key("outside"),
      key("takes", { url: "https://web.shop.example.test" }),
      key("ends_restart"),
      key("every"),
    ],
    requestedAt: Date.now(),
    expiresAt: Date.now() + 600_000,
  };
}
let asked: Awaited<ReturnType<typeof askedApproval>>;

async function closePage(p: Page): Promise<void> {
  await p.unrouteAll({ behavior: "ignoreErrors" });
  await p.context().close();
}

const context = (width: number, theme: "light" | "dark") =>
  browser!.newContext({
    viewport: { width, height: 844 },
    colorScheme: theme,
    hasTouch: width < 500,
    isMobile: width < 500,
  });

async function open(
  width: number,
  theme: "light" | "dark" = "light",
  note?: string,
): Promise<Page> {
  const ctx = await context(width, theme);
  const p = await ctx.newPage();
  await signInPage(p, stateDir, base);
  await p.route(/\/api\/approvals(\?.*)?$/, (route) =>
    route.fulfill({
      json: { ok: true, pending: [{ ...asked, ...(note ? { note } : {}) }] },
    }),
  );
  await p.route(/\/api\/notifications(\?.*)?$/, async (route) => {
    const r = await route.fetch();
    const body = (await r.json()) as Record<string, unknown>;
    await route.fulfill({
      json: {
        ...body,
        waiting: [
          {
            ...asked,
            kind: "allow",
            what: asked.summary,
            since: new Date().toISOString(),
            expiresAt: new Date(asked.expiresAt).toISOString(),
          },
        ],
      },
    });
  });
  await p.goto(`${base}/`);
  await p.locator("#den-ap-dlg[open]").waitFor({ timeout: 30_000 });
  return p;
}

describe("issue 3420: the Allow card for a worktree run", () => {
  it.each([390, 1280])(
    "shows folder, branch and command without a press at %ipx",
    async (width) => {
      if (!browser) return;
      const p = await open(width);
      const box = p.locator("#den-ap-det");
      await box.waitFor();
      const shown = (await box.textContent()) ?? "";
      expect(await p.locator("#den-ap-what").textContent()).toBe(
        await p.evaluate(
          `window.denShell.t("ap.do.service_try.worktree", { service: "shop/web" })`,
        ),
      );
      for (const part of [folder, "w/42-new-total", "npm run dev"])
        expect(shown).toContain(part);
      expect(shown.split("\n")).toHaveLength(3);
      expect(await p.locator("#den-ap-lines li").count()).toBe(3);
      expect(await p.locator("#den-ap-review").isVisible()).toBe(false);
      expect(await p.locator("#den-ap-allow").isVisible()).toBe(true);
      await closePage(p);
    },
    60_000,
  );
});

const svc = (repo: string) => ({
  address: repo,
  repo,
  service: repo,
  commands: ["up", "down", "restart"],
  logs: true,
  mode: "dev-managed",
  branch: "main",
  inWorkspaces: ["p"],
});

const running = (address: string, over: object = {}) => ({
  id: address,
  address,
  workspace: "p",
  agent: "a-1",
  dir: folder,
  branch: "w/42-new-total",
  command: "npm run dev",
  startedAt: Date.now(),
  endsAt: Date.now() + 3_600_000,
  mainRan: true,
  ...over,
});

async function services(
  width: number,
  theme: "light" | "dark",
  answer: object,
): Promise<Page> {
  const ctx = await context(width, theme);
  const p = await ctx.newPage();
  await signInPage(p, stateDir, base);
  await p.route(/\/api\/services(\?.*)?$/, (route) =>
    route.fulfill({ json: [svc("web"), svc("jobs")] }),
  );
  await p.route(/\/api\/worktree-runs$/, (route) =>
    route.fulfill({ json: { ok: true, ...answer } }),
  );
  await p.goto(`${base}/services`);
  await p.locator('[data-svpanel-open="jobs"]').waitFor({ timeout: 30_000 });
  return p;
}

const shot = async (p: Page, name: string) => {
  const dir = process.env.WT_SHOTS;
  if (dir) await p.screenshot({ path: path.join(dir, `${name}.png`) });
};

const SIZES: [number, "light" | "dark"][] = [
  [390, "light"],
  [390, "dark"],
  [1280, "light"],
  [1280, "dark"],
];

describe("issue 3420: the Services card and the bell", () => {
  it.each(SIZES)(
    "a running run has End run in place of up, down and restart (%i %s)",
    async (width, theme) => {
      if (!browser) return;
      const p = await services(width, theme, {
        runs: [running("web"), running("jobs", { mainRan: false })],
        failures: [],
      });
      await p.waitForFunction(
        () => document.querySelectorAll('[data-wt="end"]').length === 2,
      );
      expect(await p.locator('[data-wt="end"]').count()).toBe(2);
      expect(await p.locator('[data-cmd="up"]:visible').count()).toBe(0);
      expect(await p.locator('[data-type="logs"]:visible').count()).toBe(2);
      await shot(p, `running-${width}-${theme}`);
      await closePage(p);
    },
    60_000,
  );

  it.each(SIZES)(
    "shows both errors (%i %s)",
    async (width, theme) => {
      if (!browser) return;
      const f = { agent: "a-1", error: "exit 1", kind: "start" };
      const p = await services(width, theme, {
        runs: [],
        failures: [
          { ...f, id: "1", address: "web", mainBack: true },
          {
            ...f,
            id: "2",
            address: "jobs",
            kind: "restore",
            mainBack: false,
          },
        ],
      });
      await p.locator('[data-wt="main-down"]').waitFor();
      await p.locator('[data-toast="action"]').waitFor();
      await shot(p, `errors-${width}-${theme}`);
      await closePage(p);
    },
    60_000,
  );

  it.each(SIZES)(
    "the bell offers only Review, which opens the card (%i %s)",
    async (width, theme) => {
      if (!browser) return;
      const p = await open(width, theme);
      await shot(p, `card-${width}-${theme}`);
      await p.locator("#den-ap-later").click();
      await p.locator("#den-bell").click();
      const row = p.locator(`[data-ap-row="${asked.id}"]`);
      await row.waitFor();
      expect(await row.locator('[data-bell="allow"]').count()).toBe(0);
      expect(await row.locator('[data-bell="deny"]').count()).toBe(0);
      await shot(p, `bell-${width}-${theme}`);
      await row.locator('[data-bell="allow-card"]').click();
      await p.locator("#den-ap-dlg[open]").waitFor();
      await closePage(p);
    },
    60_000,
  );
});

const words = (p: Page, key: string, vars: object = {}) =>
  p.evaluate(
    `window.denShell.t(${JSON.stringify(key)}, ${JSON.stringify(vars)})`,
  ) as Promise<string>;

const who = { service: "shop/web", agent: "a-1" };

async function decided(p: Page, result: object | "never") {
  await p.route(/\/api\/approvals\/[^/]+\/decide$/, async (route) => {
    if (result !== "never") await route.fulfill({ json: { ok: true, result } });
  });
  await p.locator("#den-ap-allow").click();
}

const toast = (p: Page) => p.locator('[data-toast="action"]');

describe("issue 3420: after Allow", () => {
  it.each([390, 1280])(
    "closes the card before the service has started (%i)",
    async (width) => {
      if (!browser) return;
      const p = await open(width);
      await decided(p, "never");
      await p
        .locator("#den-ap-dlg[open]")
        .waitFor({ state: "detached", timeout: 3_000 })
        .catch(() => {});
      expect(await p.locator("#den-ap-dlg[open]").count()).toBe(0);
      await closePage(p);
    },
    60_000,
  );

  it.each([
    ["https://web.shop.example.test", "svc.wt.open", "open"],
    [null, "svc.wt.logs", "logs"],
  ])(
    "says it runs, with its button (%s)",
    async (url, button, name) => {
      if (!browser) return;
      const p = await open(390);
      await decided(p, { ok: true, service: "shop/web", url });
      await toast(p).waitFor();
      const shown = (await toast(p).textContent()) ?? "";
      expect(shown).toContain(await words(p, "svc.wt.runs", who));
      expect(
        await toast(p)
          .getByRole("button", { name: await words(p, button), exact: true })
          .count(),
      ).toBe(1);
      await shot(p, `after-allow-${name}`);
      await closePage(p);
    },
    60_000,
  );

  it("says a failed start once, in the worktree's words", async () => {
    if (!browser) return;
    const p = await open(1280);
    await decided(p, { ok: false, error: "exit 1", mainBack: true });
    await toast(p).waitFor();
    expect((await toast(p).textContent()) ?? "").toContain(
      await words(p, "svc.wt.noStartBack", { ...who, error: "exit 1" }),
    );
    expect(await p.locator("[data-toast]").count()).toBe(1);
    await closePage(p);
  }, 60_000);

  it("shows the small line at the size of the lines above it", async () => {
    if (!browser) return;
    const p = await open(1280, "light", "I need to see the new total");
    const size = (sel: string) =>
      p.locator(sel).evaluate((el) => getComputedStyle(el).fontSize);
    expect(await size("#den-ap-waits")).toBe("13px");
    expect(
      await p
        .locator("#den-ap-lines")
        .evaluate((el) => getComputedStyle(el).marginTop),
    ).toBe("10px");
    await shot(p, "card-reason-1280-light");
    await closePage(p);
  }, 60_000);
});

describe("issue 3420: a run on the Services page", () => {
  it.each([390, 1280])(
    "shows only the worktree's branch, and says when there is no address (%i)",
    async (width) => {
      if (!browser) return;
      const p = await services(width, "light", {
        runs: [
          running("web", { url: "https://web.shop.example.test" }),
          running("jobs", { url: null }),
        ],
        failures: [],
      });
      await p.waitForFunction(
        () => document.querySelectorAll('[data-wt="end"]').length === 2,
      );
      await p.evaluate(`document.dispatchEvent(new CustomEvent(
        "__DEN_CLI__:health-update",
        { detail: [{ repo: "web", service: "web", ok: true,
          openUrl: "https://web.shop.example.test" }] }))`);
      for (const name of ["web", "jobs"]) {
        const card = p.locator(`#repo-${name}`);
        expect(
          await card.locator("[data-branch]:visible").allTextContents(),
        ).toEqual(["w/42-new-total"]);
        expect(await card.locator('[data-wt="no-address"]').count()).toBe(
          name === "jobs" ? 1 : 0,
        );
      }
      expect(
        await p.evaluate(
          `!!window.denQuery?.client.getQueryData(["worktree-runs"])`,
        ),
      ).toBe(true);
      await shot(p, `running-link-${width}`);
      await closePage(p);
    },
    60_000,
  );

  it("keeps the focus on End run, and the alert, across a poll", async () => {
    if (!browser) return;
    const p = await services(1280, "light", {
      runs: [running("web")],
      failures: [
        {
          id: "9",
          address: "jobs",
          agent: "a-1",
          error: "exit 1",
          kind: "restore",
          mainBack: false,
        },
      ],
    });
    await p.locator('[data-wt="end"]').focus();
    const red = await p.locator('[data-wt="main-down"]').elementHandle();
    const polled = () =>
      p.waitForResponse(/\/api\/worktree-runs$/, { timeout: 20_000 });
    await polled();
    await polled();
    expect(await p.evaluate(`document.activeElement?.dataset.wt`)).toBe("end");
    expect(await red!.evaluate((n) => n.isConnected)).toBe(true);
    await closePage(p);
  }, 60_000);

  it("doesn't say the main checkout starts when nothing ran before", async () => {
    if (!browser) return;
    const p = await services(1280, "light", {
      runs: [running("jobs", { mainRan: false, url: null })],
      failures: [],
    });
    await p.route(/\/api\/worktree-runs\/end$/, () => {});
    await p.locator('[data-wt="end"]').click();
    const line = p.locator('[data-wt="line"]');
    const ending = await words(p, "svc.wt.ending");
    await p.waitForFunction(
      (t) => document.querySelector('[data-wt="line"]')?.textContent === t,
      ending,
    );
    expect(await line.textContent()).toBe(ending);
    await closePage(p);
  }, 60_000);

  it("reads the main checkout's failure out as an alert, with a next step", async () => {
    if (!browser) return;
    const p = await services(1280, "light", {
      runs: [],
      failures: [
        {
          id: "9",
          address: "jobs",
          agent: "a-1",
          error: "exit 1",
          kind: "restore",
          mainBack: false,
        },
      ],
    });
    const red = p.locator('[data-wt="main-down"]');
    await red.waitFor();
    expect(await red.getAttribute("role")).toBe("alert");
    expect(await red.textContent()).toBe(
      await words(p, "svc.wt.mainDown", { error: "exit 1" }),
    );
    await closePage(p);
  }, 60_000);
});
