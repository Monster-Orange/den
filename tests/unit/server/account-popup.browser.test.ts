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
const BROWSERS = ["chromium", "webkit"] as const;
const PANES = [
  "profile",
  "appearance",
  "editor",
  "navigation",
  "graph",
  "alerts",
  "agents",
];
const MOVED: Record<string, string[]> = {
  appearance: ["appearance.mode", "appearance.theme", "language", "time_zone"],
  editor: ["editor", "editor.open", "editor_overrides", "terminal"],
  navigation: ["shell.pages", "shell.pins", "shell.collapsed", "shell.dock"],
  graph: ["graph.workspaces", "graph.groupBy", "graph.direction"],
  alerts: [
    "notifications.desktop",
    "notifications.hub",
    "notifications.shared",
  ],
  agents: ["agents.layout", "agents.coach_counts", "agents.helpers_shown"],
};
const OWNER = { id: 4242, login: "octo-lead", name: "Odette Lead" };
const browsers: Partial<Record<(typeof BROWSERS)[number], Browser>> = {};
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const b of BROWSERS) browsers[b] = await launchBrowser(pw[b]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-acpop-")));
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
    browsers: BROWSERS.map((b) => browsers[b] ?? null),
    servers: [server],
    after: () => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

const skip = () => !browsers.chromium || !browsers.webkit;
const base = () => `http://localhost:${port}`;

async function open(b: (typeof BROWSERS)[number], width: number, at = "/") {
  const ctx = await browsers[b]!.newContext({
    viewport: { width, height: width > 600 ? 900 : 760 },
  });
  await signIn(ctx, stateDir, base());
  const p = await ctx.newPage();
  await p.goto(base() + at);
  await p.waitForSelector("#den-ident");
  return { ctx, p };
}

const dialogOpen = (p: Page) =>
  p.evaluate(
    () =>
      (document.querySelector("dialog#dn-account") as HTMLDialogElement | null)
        ?.open ?? false,
  );

const rows = (p: Page) =>
  p.$$eval("dialog#dn-account .dn-row[data-pane]", (els) =>
    els.map((e) => e.getAttribute("data-pane")),
  );

const shownPane = (p: Page) =>
  p.evaluate(() => {
    const s = [
      ...document.querySelectorAll("dialog#dn-account section.dn-pane"),
    ].find((e) => (e as HTMLElement).offsetParent !== null);
    return s?.getAttribute("data-pane") ?? null;
  });

const param = (p: Page) => new URL(p.url()).searchParams.get("account");

describe.each(BROWSERS)("the account pop-up, in %s", (b) => {
  it("the account entry opens a pop-up over the page, not the Settings page", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280);
    await p.click("#den-ident");
    await p.waitForSelector("dialog#dn-account[open]");
    expect(new URL(p.url()).pathname).toBe("/");
    expect(param(p)).toBe("profile");
    expect(await rows(p)).toEqual(PANES);
    expect(await shownPane(p)).toBe("profile");
    const profile = await p.textContent(
      'dialog#dn-account section.dn-pane[data-pane="profile"]',
    );
    expect(profile).toContain("Odette Lead");
    expect(profile).toContain("@octo-lead");
    expect(
      await p.isVisible(
        'section.dn-pane[data-pane="profile"] [data-acct-signout]',
      ),
    ).toBe(true);
    await ctx.close();
  }, 60_000);

  it("each pane holds your own Settings rows, drawn live", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/?account=profile");
    await p.waitForSelector("dialog#dn-account[open]");
    for (const [pane, ids] of Object.entries(MOVED)) {
      await p.click(`.dn-row[data-pane="${pane}"]`);
      expect(param(p)).toBe(pane);
      for (const id of ids)
        await p.waitForSelector(
          `dialog#dn-account section.dn-pane[data-pane="${pane}"] [data-setting="${id}"]`,
          { state: "visible", timeout: 15_000 },
        );
      expect(await shownPane(p)).toBe(pane);
    }
    await ctx.close();
  }, 90_000);

  it("a row changed in the pop-up is saved", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/?account=graph");
    await p.waitForSelector("dialog#dn-account[open]");
    const row =
      'section.dn-pane[data-pane="graph"] [data-setting="graph.workspaces"]';
    const off = `${row} .seg button[aria-pressed="false"]`;
    await p.waitForSelector(off, { state: "visible", timeout: 15_000 });
    const want = await p.getAttribute(off, "data-v");
    await p.click(off);
    await p.waitForSelector(`${row} .set-saved.ok`, { timeout: 15_000 });
    const saved = await p.evaluate(async () => {
      const r = await fetch("/api/settings", { cache: "no-store" });
      return ((await r.json()) as { graph?: { workspaces?: string } }).graph
        ?.workspaces;
    });
    expect(saved).toBe(want);
    await ctx.close();
  }, 60_000);

  it("a link with ?account=<pane> opens straight at that pane", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/?account=graph");
    await p.waitForSelector("dialog#dn-account[open]");
    expect(await shownPane(p)).toBe("graph");
    await ctx.close();
  }, 60_000);

  it("Esc closes it, clears ?account, and puts focus back on the entry", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280);
    await p.click("#den-ident");
    await p.waitForSelector("dialog#dn-account[open]");
    await p.keyboard.press("Escape");
    await p.waitForFunction(
      () =>
        !(document.querySelector("dialog#dn-account") as HTMLDialogElement)
          ?.open,
    );
    expect(param(p)).toBeNull();
    expect(await p.evaluate(() => document.activeElement?.id)).toBe(
      "den-ident",
    );
    await ctx.close();
  }, 60_000);

  it("/settings no longer lists your own rows, and an old link to one opens Account", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/settings#appearance");
    await p.waitForSelector("dialog#dn-account[open]", { timeout: 15_000 });
    expect(await shownPane(p)).toBe("appearance");
    for (const id of Object.values(MOVED).flat())
      expect(await p.$(`#set-body [data-setting="${id}"]`)).toBeNull();
    expect(
      await p.$('#set-body [data-setting="appearance.org-theme"]'),
    ).not.toBeNull();
    expect(
      await p.$('#set-body [data-setting="shell.projectOrder"]'),
    ).not.toBeNull();
    await p.keyboard.press("Escape");
    await p.click("[data-acct-open]");
    await p.waitForSelector("dialog#dn-account[open]");
    await ctx.close();
  }, 60_000);

  it("on a phone: the list first, a pane over it, and back to the list", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 390, "/?account");
    await p.waitForSelector("dialog#dn-account[open]");
    expect(await shownPane(p)).toBeNull();
    expect(await p.isVisible('.dn-row[data-pane="appearance"]')).toBe(true);
    await p.click('.dn-row[data-pane="appearance"]');
    expect(await shownPane(p)).toBe("appearance");
    await p.click('section.dn-pane[data-pane="appearance"] [data-dn-back]');
    expect(await shownPane(p)).toBeNull();
    expect(await dialogOpen(p)).toBe(true);
    const wide = await p.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wide).toBe(false);
    await ctx.close();
  }, 60_000);
});
