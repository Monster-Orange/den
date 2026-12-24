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
import { until } from "../helpers/find.js";

const ENGINE = path.resolve(__dirname, "../../..");
const BROWSERS = ["chromium", "webkit"] as const;
const PANES = [
  "profile",
  "alerts",
  "appearance",
  "editor",
  "navigation",
  "graph",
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

async function open(
  b: (typeof BROWSERS)[number],
  width: number,
  at = "/",
  noneWaiting = false,
) {
  const ctx = await browsers[b]!.newContext({
    viewport: { width, height: width > 600 ? 900 : 760 },
  });
  await signIn(ctx, stateDir, base());
  if (noneWaiting)
    await ctx.route("**/api/web/waiting", (r) =>
      r.fulfill({ json: { waiting: [] } }),
    );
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
  p.$$eval("dialog#dn-account a[data-pane]", (els) => [
    ...new Set(els.map((e) => e.getAttribute("data-pane"))),
  ]);

const shownPane = (p: Page) =>
  p.evaluate(() => {
    const s = [
      ...document.querySelectorAll("dialog#dn-account section[data-pane]"),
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
    const profile = 'dialog#dn-account section[data-pane="profile"]';
    expect(await p.textContent(`${profile} [data-entry="acct.name"]`)).toContain(OWNER.name);
    expect(await p.textContent(`${profile} [data-entry="acct.login"]`)).toContain(`@${OWNER.login}`);
    expect(await p.isVisible(`${profile} [data-dn-action="acct|signout"]`)).toBe(true);
    await ctx.close();
  }, 60_000);

  it("each pane holds your own Settings rows, drawn live", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/?account=profile");
    await p.waitForSelector("dialog#dn-account[open]");
    for (const [pane, ids] of Object.entries(MOVED)) {
      await p.click(`dialog#dn-account a[data-pane="${pane}"]`);
      expect(param(p)).toBe(pane);
      for (const id of ids)
        await p.waitForSelector(
          `dialog#dn-account section[data-pane="${pane}"] [data-entry="${id}"]`,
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
      'section[data-pane="graph"] [data-entry="graph.workspaces"]';
    await p.waitForSelector(`${row} input[type="radio"]`, { state: "attached", timeout: 15_000 });
    const want = await p.$eval(row, (el) =>
      [...el.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find((i) => !i.checked)?.value ?? "",
    );
    expect(want).not.toBe("");
    await p.click(`${row} label:has(input[value="${want}"])`);
    expect(
      await p.evaluate(async () => {
        const r = await fetch("/api/settings", { cache: "no-store" });
        return ((await r.json()) as { graph?: { workspaces?: string } }).graph
          ?.workspaces;
      }),
    ).not.toBe(want);
    await p.click("dialog#dn-account [data-dn-foot='save']");
    await until(
      "graph.workspaces to be saved",
      async () =>
        (await p.evaluate(async () => {
          const r = await fetch("/api/settings", { cache: "no-store" });
          return ((await r.json()) as { graph?: { workspaces?: string } }).graph
            ?.workspaces;
        })) === want,
      { timeout: 15_000 },
    );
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
    const { ctx, p } = await open(b, 1280, "/", true);
    await p.click("#den-ident");
    await p.waitForSelector("dialog#dn-account[open]");
    await p.waitForFunction(() => {
      const d = document.querySelector("dialog#dn-account");
      return !!d?.querySelector('section[data-pane]:not([hidden])') && !d.querySelector("[aria-busy], [data-dn-load], [data-dn-lazy]") && d.contains(document.activeElement);
    });
    await p.evaluate(() =>
      document.querySelector("dialog#dn-account")?.addEventListener(
        "close",
        () => document.documentElement.setAttribute("data-t-closed", ""),
        { once: true },
      ),
    );
    await p.keyboard.press("Escape");
    await p.waitForSelector("html[data-t-closed]", { state: "attached" });
    expect(param(p)).toBeNull();
    await p.waitForFunction(
      () => document.activeElement?.id === "den-ident",
      undefined,
      { timeout: 5_000 },
    );
    await ctx.close();
  }, 60_000);

  it("an open that ends with no pop-up leaves no focus watcher on the page", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/", true);
    const left = await p.evaluate(`(async () => {
      const m = await import("/settings/ui/account-popup.js");
      m.accountNav();
      const realShow = HTMLDialogElement.prototype.showModal;
      const Real = window.MutationObserver;
      const made = [];
      HTMLDialogElement.prototype.showModal = function () {
        throw new Error("refused");
      };
      window.MutationObserver = class extends Real {
        constructor(fn) {
          super(fn);
          this.live = false;
          made.push(this);
        }
        observe(...a) {
          this.live = true;
          super.observe(...a);
        }
        disconnect() {
          this.live = false;
          super.disconnect();
        }
      };
      const opening = m.openAccount("profile", document.getElementById("den-ident"));
      const watcher = made[0];
      window.MutationObserver = Real;
      await opening.catch(() => {});
      await new Promise((r) => setTimeout(r, 0));
      HTMLDialogElement.prototype.showModal = realShow;
      return {
        open: !!document.querySelector("dialog#dn-account[open]"),
        watching: watcher?.live ?? null,
      };
    })()`);
    expect(left).toEqual({ open: false, watching: false });
    await ctx.close();
  }, 60_000);

  it("Esc puts focus back on the entry even when the rail drew a new entry while the pop-up was open", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/", true);
    await p.click("#den-ident");
    await p.waitForSelector("dialog#dn-account[open]");
    await p.evaluate(() => {
      const old = document.querySelector("#den-ident")!;
      old.replaceWith(old.cloneNode(true));
    });
    await p.keyboard.press("Escape");
    await p.waitForFunction(
      () => !document.querySelector("dialog#dn-account[open]"),
    );
    await p.waitForFunction(
      () => document.activeElement?.id === "den-ident",
      undefined,
      { timeout: 5_000 },
    );
    await ctx.close();
  }, 60_000);

  it("an old /settings link to one of your own rows opens Account at its pane", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/settings#appearance");
    await p.waitForSelector("dialog#dn-account[open]", { timeout: 15_000 });
    expect(await shownPane(p)).toBe("appearance");
    for (const id of Object.values(MOVED).flat())
      expect(await p.$(`#set-body [data-setting="${id}"]`)).toBeNull();
    await ctx.close();
  }, 60_000);

  it("on a phone: the list first, a pane over it, and back to the list", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 390, "/?account");
    await p.waitForSelector("dialog#dn-account[open]");
    expect(await shownPane(p)).toBeNull();
    expect(await p.isVisible('dialog#dn-account a[data-pane="appearance"]')).toBe(true);
    await p.click('dialog#dn-account a[data-pane="appearance"]');
    expect(await shownPane(p)).toBe("appearance");
    await p.click('section[data-pane="appearance"] [data-dn-back]');
    await p.waitForFunction(
      () =>
        [...document.querySelectorAll("dialog#dn-account section[data-pane]")].every(
          (e) => (e as HTMLElement).offsetParent === null,
        ),
      undefined,
      { timeout: 5_000 },
    );
    expect(await shownPane(p)).toBeNull();
    expect(await dialogOpen(p)).toBe(true);
    const wide = await p.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wide).toBe(false);
    await ctx.close();
  }, 60_000);
});

describe.each(BROWSERS)("the Settings pop-up, in %s", (b) => {
  it("Esc closes it and puts focus back on the rail's Settings link", async () => {
    if (skip()) return;
    const { ctx, p } = await open(b, 1280, "/", true);
    await p.click('[data-nav="settings"]');
    await p.waitForSelector("dialog#dn-settings[open]");
    await p.waitForFunction(() => {
      const d = document.querySelector("dialog#dn-settings");
      return !!d?.querySelector("section[data-pane]:not([hidden])") && !d.querySelector("[aria-busy], [data-dn-load], [data-dn-lazy]") && d.contains(document.activeElement);
    });
    await p.evaluate(() =>
      document.querySelector("dialog#dn-settings")?.addEventListener(
        "close",
        () => document.documentElement.setAttribute("data-t-closed", ""),
        { once: true },
      ),
    );
    await p.keyboard.press("Escape");
    await p.waitForSelector("html[data-t-closed]", { state: "attached" });
    expect(
      await p.evaluate(() =>
        document.activeElement?.getAttribute("data-nav"),
      ),
    ).toBe("settings");
    await ctx.close();
  }, 60_000);
});

describe("an old /settings link with a hash it doesn't own", () => {
  const FAKE = "A".repeat(20) + "b".repeat(20) + "_-9";
  const queries = (p: Page) => {
    const seen: string[] = [];
    p.on("request", (r) => {
      const u = new URL(r.url());
      seen.push(u.pathname + u.search);
    });
    return seen;
  };
  it("keeps the hash as a hash, so the page takes it and no request carries it", async () => {
    if (skip()) return;
    const ctx = await browsers.chromium!.newContext({ viewport: { width: 1280, height: 900 } });
    await signIn(ctx, stateDir, base());
    const p = await ctx.newPage();
    const seen = queries(p);
    await p.goto(`${base()}/settings#ak=${FAKE}`);
    await p.waitForURL((u) => u.pathname === "/" && u.searchParams.get("settings") === "general");
    await p.waitForSelector("#den-ident");
    expect(await p.evaluate(() => localStorage.getItem("den.approveKey"))).toBe(FAKE);
    expect(seen.filter((s) => /ak(=|%3D)/i.test(s) || s.includes(FAKE))).toEqual([]);
    await ctx.close();
  }, 60_000);
  it("passes any other unknown hash through unchanged, never into the query", async () => {
    if (skip()) return;
    const ctx = await browsers.chromium!.newContext({ viewport: { width: 1280, height: 900 } });
    await signIn(ctx, stateDir, base());
    const p = await ctx.newPage();
    const seen = queries(p);
    await p.goto(`${base()}/settings#not-a-setting-x7`);
    await p.waitForURL((u) => u.pathname === "/" && u.searchParams.get("settings") === "general");
    expect(new URL(p.url()).hash).toBe("#not-a-setting-x7");
    expect(seen.filter((s) => s.includes("not-a-setting-x7"))).toEqual([]);
    await ctx.close();
  }, 60_000);
});
