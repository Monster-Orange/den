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
let mode: "ok" | "empty" | "down" = "ok";
const copied: Record<string, unknown>[] = [];

const ROWS = [
  {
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
  },
  {
    id: "rec_ux",
    slug: "ux-designer",
    version: 7,
    name: "UX designer",
    summary: "Starts from the user's goal; hands off a short spec.",
    role: "designer",
    visibility: "team",
    owner: "lee",
  },
];

function fakeHub(req: http.IncomingMessage, res: http.ServerResponse): void {
  const u = new URL(req.url ?? "/", "http://x");
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (!u.pathname.startsWith("/api/personas")) return send(404, {});
  if (mode === "down") return send(503, {});
  if (req.method === "POST") {
    let text = "";
    req.on("data", (d) => (text += String(d)));
    req.on("end", () => {
      copied.push(JSON.parse(text) as Record<string, unknown>);
      send(409, { error: "taken", code: "persona_exists" });
    });
    return;
  }
  if (u.pathname === "/api/personas")
    return send(200, { personas: mode === "empty" ? [] : ROWS });
  const row = ROWS.find((r) => u.pathname === `/api/personas/${r.slug}`);
  return row
    ? send(200, { ...row, body: "Do the work." })
    : send(404, { code: "persona_not_found" });
}

const userYml = (linked: boolean) =>
  fs.writeFileSync(
    path.join(root, "config", "local", "user.yml"),
    'web:\n  github_client_id: ""\n' +
      (linked
        ? `hub:\n  url: ${hubUrl}\n  token: "file:${path.join(tmp, "token")}"\n`
        : ""),
  );

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2344-")));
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
  userYml(true);
  fs.mkdirSync(path.join(stateDir, "hub"), { recursive: true });
  fs.writeFileSync(
    path.join(stateDir, "hub", "bound.json"),
    JSON.stringify({ url: hubUrl, origin: hubUrl, company: "acme", at: "" }),
  );
  fs.mkdirSync(path.join(stateDir, "personas"), { recursive: true });
  fs.writeFileSync(
    path.join(stateDir, "personas", "ops-helper.md"),
    "---\nname: ops-helper\nrole: operator\ndescription: Keeps services up.\n---\n\nKeep services up.\n",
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
const row = (id: string) => `dialog#dn-settings [data-pid="${id}"]`;

async function shot(p: Page, name: string): Promise<void> {
  const dir = process.env.DEN2344_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await p.screenshot({ path: path.join(dir, `${name}.png`) });
}

async function pane(width: number): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
  });
  const p = await ctx.newPage();
  await signInPage(p, stateDir, base());
  await p.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  await p.goto(`${base()}/?settings=agents`);
  await p.waitForSelector(at("new"), { timeout: 30_000 });
  return p;
}

async function read(p: Page): Promise<void> {
  await p.$eval("dialog#dn-settings", (d) => d.setAttribute("data-old", ""));
  await p.click(at("read"));
  await p.waitForSelector("dialog#dn-settings:not([data-old])");
}

const sideways = (p: Page) =>
  p.evaluate(async () => {
    const d = document.querySelector("dialog#dn-settings")!;
    const moving = () =>
      d
        .getAnimations({ subtree: true })
        .filter(
          (a) =>
            a.playState === "running" &&
            a.effect?.getComputedTiming().iterations !== Infinity,
        );
    for (let now = moving(); now.length; now = moving())
      await Promise.allSettled(now.map((a) => a.finished));
    return [...d.querySelectorAll<HTMLElement>(".dn-pane:not([hidden]) *")]
      .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1)
      .map((e) => e.className)
      .slice(0, 5);
  });

async function see(p: Page, name: string): Promise<void> {
  await p.locator(at("new")).scrollIntoViewIfNeeded();
  await shot(p, name);
  expect(await sideways(p)).toEqual([]);
}

describe("2344: Settings, Personas in a browser", () => {
  it.each([1280, 390])(
    "From Hub and In this Den, then each Hub state (%i px)",
    async (width) => {
      if (!browser) return;
      mode = "ok";
      userYml(true);
      const p = await pane(width);
      await p.addStyleTag({ content: ":root { --dur: 1s !important; }" });
      await read(p);
      await p.waitForSelector(row("hub.careful-reviewer"));
      await p.waitForSelector(row("ops-helper"));
      expect(await sideways(p)).toEqual([]);
      await p.waitForFunction(
        (chips) => document.querySelectorAll(chips).length === 2,
        `${row("hub.ux-designer")} [data-chip]`,
      );
      await see(p, `pane-${width}`);
      await p.locator(row("hub.ux-designer")).scrollIntoViewIfNeeded();
      await shot(p, `pane-hub-${width}`);
      await p.locator(row("ops-helper")).scrollIntoViewIfNeeded();
      await shot(p, `pane-den-${width}`);

      mode = "down";
      await read(p);
      await p.waitForSelector(
        'dialog#dn-settings [data-entry="agents.personas|hubhead"] [role="alert"]',
      );
      await p.waitForSelector(row("hub.careful-reviewer"));
      await see(p, `unreachable-${width}`);

      mode = "empty";
      await read(p);
      await p.waitForSelector(row("hub.careful-reviewer"), {
        state: "detached",
      });
      await see(p, `empty-${width}`);

      userYml(false);
      await p.reload();
      await p.waitForSelector(at("link"), { timeout: 30_000 });
      expect(await p.locator(at("hubnew")).count()).toBe(0);
      await see(p, `unlinked-${width}`);
      await p.context().close();
    },
    120_000,
  );

  it.each([1280, 390])(
    "Copy to Hub says why Hub refused (%i px)",
    async (width) => {
      if (!browser) return;
      mode = "ok";
      userYml(true);
      copied.length = 0;
      const p = await pane(width);
      await p.click(at("menu|ops-helper"));
      await p.click('[data-mx="copy"]');
      const ok = p.locator(
        'dialog[open][data-dk-kind="confirm"] [data-dk="ok"]',
      );
      await ok.waitFor();
      await shot(p, `copy-ask-${width}`);
      await ok.click();
      await p.waitForFunction(() => {
        const said = (
          window as unknown as { denShell: { t(k: string): string } }
        ).denShell.t("pe.copy.persona_exists");
        return [
          ...document.querySelectorAll(
            '[data-toasts] [data-toast="error"] [data-toast-msg]',
          ),
        ].some((e) => e.textContent === said);
      });
      expect(await p.locator("dialog[open]:not(#dn-settings)").count()).toBe(0);
      await shot(p, `copy-refused-${width}`);
      expect(copied.map((c) => c.slug)).toEqual(["ops-helper"]);
      await p.context().close();
    },
    120_000,
  );

  it.each([1280, 390])(
    "issue 2506: read redraws the open dialog in place (%i px)",
    async (width) => {
      if (!browser) return;
      mode = "ok";
      userYml(true);
      const p = await pane(width);
      await read(p);
      await p.waitForSelector(row("hub.careful-reviewer"));
      await sideways(p);
      await p.locator(at("read")).focus();
      await p.evaluate(() => {
        const w = window as unknown as { kept: Element; slides: number };
        w.kept = document.querySelector("dialog#dn-settings")!;
        w.slides = 0;
        document.addEventListener(
          "animationstart",
          (e) => {
            if (e.animationName === "dn-in") w.slides++;
          },
          true,
        );
      });
      mode = "empty";
      await p.keyboard.press("Enter");
      await p.waitForSelector(row("hub.ux-designer"), { state: "detached" });
      await p.waitForSelector("dialog#dn-settings:not([aria-busy])");
      await sideways(p);
      expect(
        await p.evaluate(() => {
          const w = window as unknown as { kept: Element; slides: number };
          return {
            same: document.querySelector("dialog#dn-settings") === w.kept,
            slides: w.slides,
            focus: (document.activeElement as HTMLElement).dataset.dnAction,
          };
        }),
      ).toEqual({ same: true, slides: 0, focus: "agents.personas|read" });
      await p.context().close();
    },
    120_000,
  );

  it("the Allow applies the mode and commands (1280 px)", async () => {
    if (!browser) return;
    mode = "ok";
    userYml(true);
    const p = await pane(1280);
    await read(p);
    const waiting = `${row("hub.careful-reviewer")} [data-ask="waiting"]`;
    await p.waitForSelector(waiting);
    await p.click(at("allow|hub.careful-reviewer"));
    await p.waitForSelector("#den-ap-dlg[open]", { timeout: 15_000 });
    await shot(p, "allow-ask-1280");
    await p.click("#den-ap-allow");
    await p.waitForSelector(
      `${row("hub.careful-reviewer")} [data-ask="allowed"]`,
      { timeout: 15_000 },
    );
    await see(p, "allowed-1280");
    await p.context().close();
  }, 120_000);
});
