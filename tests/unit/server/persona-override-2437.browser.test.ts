import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
let browser: Browser | null = null;
let tmp = "";
let root = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;
let hub: http.Server;
let hubUrl = "";
let permissions = "default";

const ROW = {
  id: "rec_careful",
  slug: "careful-reviewer",
  version: 4,
  name: "Careful reviewer",
  summary: "Reviews pull requests; asks for a failing test first.",
  role: "reviewer",
  visibility: "company",
  owner: "maya",
  mode: "auto",
  allowed_commands: ["git", "npm test"],
};

function fakeHub(req: http.IncomingMessage, res: http.ServerResponse): void {
  const u = new URL(req.url ?? "/", "http://x");
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (u.pathname === "/api/installs/self/github")
    return send(200, {
      orgs: [{ org: "acme", access: "all", covered: 3, total: 3 }],
    });
  if (u.pathname === "/api/personas")
    return send(200, { personas: [ROW], permissions });
  if (u.pathname === `/api/personas/${ROW.slug}`)
    return send(200, { ...ROW, body: "Do the work.", permissions });
  return send(404, {});
}

const userYml = (more: string) =>
  fs.writeFileSync(
    path.join(root, "config", "local", "user.yml"),
    `web:\n  github_client_id: ""\nhub:\n  url: ${hubUrl}\n  token: "file:${path.join(tmp, "token")}"\n${more}`,
  );

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2437-")));
  root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  hub = http.createServer(fakeHub);
  await new Promise<void>((r) => hub.listen(0, "127.0.0.1", r));
  hubUrl = `http://127.0.0.1:${(hub.address() as AddressInfo).port}`;
  fs.writeFileSync(path.join(tmp, "token"), "hub-token\n", { mode: 0o600 });
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
  );
  userYml("");
  fs.mkdirSync(path.join(stateDir, "hub"), { recursive: true });
  fs.writeFileSync(
    path.join(stateDir, "hub", "bound.json"),
    JSON.stringify({ url: hubUrl, origin: hubUrl, company: "acme", at: "" }),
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
      hub?.close();
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

const base = () => `http://localhost:${port}`;
const at = (verb: string) => `[data-dn-action="agents.personas|${verb}"]`;
const ROW_AT = 'dialog#dn-settings [data-pid="hub.careful-reviewer"]';
const chip = (from: string) => `${ROW_AT} [data-from="${from}"]`;
const FORM = "dialog#pe-ov-dlg[open]";

async function shot(p: Page, name: string): Promise<void> {
  const dir = process.env.DEN2437_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await p.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
  await p.screenshot({ path: path.join(dir, `${name}.png`) });
}

const stoppedAgent = () => {
  fs.mkdirSync(path.join(stateDir, "agents"), { recursive: true });
  fs.writeFileSync(
    path.join(stateDir, "agents", "reviewer-1.json"),
    JSON.stringify({
      id: "reviewer-1",
      persona: "hub.careful-reviewer",
      personaOrigin: "hub",
      runtime: "den-claude",
      workspace: "default",
      cwd: "/home/maya/acme-web",
      session: { backend: "den-pty", id: "gone" },
      sessionName: "default:reviewer-1",
      startedAt: "2026-12-12T10:00:00.000Z",
      stoppedAt: "2026-12-12T11:00:00.000Z",
    }),
    { mode: 0o600 },
  );
};

async function read(p: Page): Promise<void> {
  await p.$eval("dialog#dn-settings", (d) => d.setAttribute("data-old", ""));
  await p.click(at("read"));
  await p.waitForSelector("dialog#dn-settings:not([data-old])");
}

async function pane(width: number, scheme: "light" | "dark"): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    colorScheme: scheme,
  });
  const p = await ctx.newPage();
  await signInPage(p, stateDir, base());
  await p.goto(`${base()}/?settings=agents`);
  await p.waitForSelector(at("new"), { timeout: 30_000 });
  await read(p);
  await p.waitForSelector(ROW_AT);
  return p;
}

const menuInsideDialog = (p: Page) =>
  p.evaluate(() => {
    const box = (s: string) =>
      document.querySelector(s)!.getBoundingClientRect();
    const opener = document.querySelector(
      '[aria-haspopup="menu"][aria-expanded="true"]',
    )!;
    const menu = `#${opener.getAttribute("aria-controls")}`;
    return box(menu).right <= box("dialog#dn-settings").right;
  });

const openMenu = async (p: Page) => {
  await p.locator(ROW_AT).scrollIntoViewIfNeeded();
  await p.click(at("menu|hub.careful-reviewer"));
  await p.waitForSelector('[role="menu"]');
};

const openForm = async (p: Page) => {
  await openMenu(p);
  await p.click('[data-mx="override"]');
  await p.waitForSelector(FORM);
};

const submit = (p: Page) =>
  p.click(`${FORM} form[data-dn-row="form"] button[type="submit"]`);

const VIEWS: Array<[1280 | 390, "light" | "dark"]> = [
  [1280, "light"],
  [1280, "dark"],
  [390, "light"],
  [390, "dark"],
];

describe.each(VIEWS)(
  "2437: Hub mode and commands (%i px, %s)",
  (width, scheme) => {
    const tag = `${width}-${scheme}`;

    it("default, a local change and back, then strict", async () => {
      if (!browser) return;
      permissions = "default";
      fs.rmSync(path.join(stateDir, "agents", "reviewer-1.json"), {
        force: true,
      });
      fs.rmSync(path.join(stateDir, "hub-personas"), {
        recursive: true,
        force: true,
      });
      const p = await pane(width, scheme);
      await p.waitForSelector(`${ROW_AT} [data-ask="waiting"]`);
      await p.waitForSelector(chip("waiting"));
      expect(
        await p
          .locator(`${ROW_AT} [data-dn-action]`)
          .evaluateAll((all) =>
            all.map((e) => e.getAttribute("data-dn-action")),
          ),
      ).toEqual(
        ["open", "menu", "allow"].map(
          (verb) => `agents.personas|${verb}|hub.careful-reviewer`,
        ),
      );
      await p.locator(ROW_AT).scrollIntoViewIfNeeded();
      await shot(p, `1-waiting-for-allow-${tag}`);

      await p.click(at("allow|hub.careful-reviewer"));
      await p.waitForSelector("#den-ap-dlg[open]", { timeout: 15_000 });
      await p.click("#den-ap-allow");
      await p.waitForSelector(`${ROW_AT} [data-ask="allowed"]`, {
        timeout: 15_000,
      });
      await p.locator(ROW_AT).scrollIntoViewIfNeeded();
      await shot(p, `2-hub-default-${tag}`);

      await openMenu(p);
      expect(await menuInsideDialog(p)).toBe(true);
      await shot(p, `3-menu-${tag}`);
      await p.keyboard.press("Escape");
      await openForm(p);
      await shot(p, `4-dialog-first-open-${tag}`);
      await p.click(`${FORM} label:has(input[value="edits"])`);
      await submit(p);
      await p.waitForSelector(chip("local"), { timeout: 15_000 });
      await p.locator(ROW_AT).scrollIntoViewIfNeeded();
      await shot(p, `5-local-change-${tag}`);

      await openForm(p);
      const centers = await p
        .locator(`${FORM} [data-dn-action="cancel"]`)
        .evaluate((cancel) => [
          ...new Set(
            [...cancel.parentElement!.querySelectorAll("button")].map((b) =>
              Math.round(
                b.getBoundingClientRect().top +
                  b.getBoundingClientRect().height / 2,
              ),
            ),
          ),
        ]);
      expect(centers).toHaveLength(1);
      await shot(p, `6-back-to-hub-${tag}`);
      await p.click(`${FORM} [data-dn-action="useHub"]`);
      await p.waitForSelector(chip("hub_default"), { timeout: 15_000 });

      permissions = "strict";
      await read(p);
      await p.waitForSelector(chip("hub_strict"));
      await p.waitForSelector(`${ROW_AT} [data-why="strict_locked"]`);
      await p.locator(ROW_AT).scrollIntoViewIfNeeded();
      await shot(p, `7-strict-${tag}`);
      await openMenu(p);
      expect(
        await p.locator('[role="menu"] [data-mx="override"]').count(),
      ).toBe(0);
      expect(await menuInsideDialog(p)).toBe(true);
      await shot(p, `9-strict-menu-${tag}`);
      await p.keyboard.press("Escape");

      userYml("agents:\n  default_mode: edits\n");
      await read(p);
      await p.waitForSelector(`${ROW_AT} [data-why="hub_wants_more"]`);
      await p.locator(ROW_AT).scrollIntoViewIfNeeded();
      await shot(p, `8-strict-hub-asks-more-${tag}`);
      userYml("");
      await p.context().close();
    }, 180_000);

    it("a stopped agent's details say where each value came from", async () => {
      if (!browser) return;
      permissions = "strict";
      stoppedAgent();
      const p = await pane(width, scheme);
      await p.goto(`${base()}/agents`);
      const stopped = p.locator(
        '#agl [data-agent="reviewer-1"] button[data-details]',
      );
      await stopped.waitFor({ state: "attached", timeout: 30_000 });
      if (!(await stopped.isVisible()))
        await p.click("#agl details[data-stopped] > summary");
      await stopped.click();
      await p.waitForSelector('[data-perm="commands"]', {
        timeout: 15_000,
      });
      expect(
        await p
          .locator('[data-perm="mode"] [data-chip="source"]')
          .evaluate((e) => getComputedStyle(e).borderTopStyle),
      ).toBe("solid");
      expect(
        await p.locator('[data-perm="mode"]').getAttribute("data-from"),
      ).toBe("hub_strict");
      await shot(p, `10-agent-details-${tag}`);
      await p.context().close();
    }, 120_000);
  },
);
