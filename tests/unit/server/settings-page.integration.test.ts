/**
 * Settings (R21), the pop-up over the page you're on, against a real
 * server on a fixture distribution, in a real browser.
 *
 * Writes go only to per-user, gitignored state: config/local/user.yml
 * (POST /api/settings) and config/local/workspaces.yml (POST
 * /api/workspaces/settings). Nothing writes except an explicit change:
 * opening the pop-up, searching, moving between panes, changing the
 * query, reload and back/forward write nothing at all (no POST, no
 * file). A user setting changes only user.yml; the workspace editor (on
 * change) only workspaces.yml; the distribution's tracked config never.
 *
 * Also: the search is labelled and / focuses it; the panes are a nav
 * with aria-current; a search with no match says so; every control has
 * a name; distribution rows are read-only with their file named; the
 * old entry points land on the matching pane.
 *
 * Needs Playwright's chromium; DEN_SKIP_BROWSER_TESTS=1 skips it.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import type { Browser, Page } from "playwright";
import { spawnServer, stopServer } from "../../child-servers.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = process.cwd();
const PORT = 23876 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
let tmp: string;
let dist: string;
let server: ChildProcess | null = null;
let browser: Browser | null = null;

const POP = 'dialog[data-dn-param="settings"]';
const PANE = (id: string) => `${POP} section[data-dn-pane="${id}"]`;
const RAIL = (id: string) => `${POP} a[data-dn-pane="${id}"]`;
const SHOWN = `${POP}[open] section[data-dn-pane]:not([hidden]) [data-setting]`;

const USER_YML = path.join("dist", "config", "local", "user.yml");
const WS_YML = path.join("dist", "config", "local", "workspaces.yml");
const TRACKED = [
  path.join("dist", "den.yml"),
  path.join("dist", "config", "den.yml"),
];

function get(p: string): Promise<{ status: number; location?: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(`${BASE}${p}`, (res) => {
        res.resume();
        resolve({
          status: res.statusCode ?? 0,
          location: res.headers.location,
        });
      })
      .on("error", reject);
  });
}

/** Every file under tmp → sha256. */
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.isFile()) {
        // The running server writes its own state atomically (a .tmp file
        // renamed into place), so a file listed here can be gone a moment
        // later: it was never there to compare.
        let body: Buffer;
        try {
          body = fs.readFileSync(abs);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
          throw err;
        }
        out[path.relative(tmp, abs)] = createHash("sha256")
          .update(body)
          .digest("hex");
      }
    }
  };
  walk(tmp);
  return out;
}
/**
 * R21 is about config: the files a save changed, and the audit row that
 * names the writer. Den's other state (home/.den: the UK-2 request ledger,
 * sessions) changes as the server runs and is not what a save writes.
 */
const STATE = "home/.den/";
const AUDIT = "home/.den/audit.jsonl";
const CACHE = /\/\.graph-cache\.json$/;
const changedSince = (before: Record<string, string>) => {
  const after = snapshot();
  return Object.keys({ ...before, ...after })
    .filter((f) => !f.startsWith(STATE) || f === AUDIT)
    .filter((f) => !CACHE.test(f))
    .filter((f) => before[f] !== after[f])
    .sort();
};

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-set-")));
  dist = path.join(tmp, "dist");
  fs.mkdirSync(path.join(dist, "config", "local"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "home"));
  fs.mkdirSync(path.join(tmp, "repos", "shop"), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, "repos", "shop", ".den.yml"),
    "name: shop\nservices:\n  web: {}\n",
  );
  fs.writeFileSync(
    path.join(dist, "config", "local", "service-catalog.yml"),
    "shop:\n  gh: acme/shop\n",
  );
  fs.writeFileSync(path.join(dist, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(dist, "config", "den.yml"),
    yaml.stringify({
      brand: { name: "Acme", theme: "den" },
      github_org: "acme-corp",
      orgs: { "acme-corp": { label: "Acme" }, globex: {} },
      web: { port: 18888 },
      environments: ["local", "dev"],
      edge: { org: "acme", domain: "acme.test" },
    }),
  );
  fs.writeFileSync(
    path.join(dist, "config", "local", "user.yml"),
    yaml.stringify({ editor: "vim" }),
  );
  fs.writeFileSync(
    path.join(dist, "config", "local", "workspaces.yml"),
    yaml.stringify({
      active: ["ws-a", "ws-b"],
      focus: "ws-a",
      workspaces: {
        // One service, so the workspace view shows its tabs.
        "ws-a": {
          services: {
            shop: {
              mode: "dev-managed",
              path: path.join(tmp, "repos", "shop"),
            },
          },
          editor: "vim",
        },
        "ws-b": { services: {} },
      },
    }),
  );
  // A fake sudo that needs a password (sudo -n fails): never this
  // machine's (the real-CLI sentinel, tests/sentinel.ts).
  const fakeSudo = path.join(tmp, "bin", "sudo");
  fs.mkdirSync(path.dirname(fakeSudo), { recursive: true });
  fs.writeFileSync(fakeSudo, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  server = spawnServer(
    process.execPath,
    [
      path.join(ENGINE, "node_modules", ".bin", "tsx"),
      path.join(ENGINE, "src", "ui", "server", "index.ts"),
    ],
    {
      cwd: dist,
      env: {
        ...process.env,
        DEN_ROOT: dist,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: path.join(tmp, "home", ".den"),
        HOME: path.join(tmp, "home"),
        PORT: String(PORT),
        DEN_NO_OPEN: "1",
        DEN_SYSTEM_SUDO: fakeSudo,
      },
      stdio: ["ignore", "ignore", "ignore"],
    },
  );
  const start = Date.now();
  while (Date.now() - start < 20_000) {
    try {
      if ((await get("/api/server-info")).status === 200) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("server did not start within 20s");
}, 40_000);

afterAll(async () => {
  await browser?.close();
  await stopServer(server ?? undefined);
  server = null;
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

/** The pop-up, open on a pane, recording every POST the page sends. */
async function open(
  url = "/settings",
  /** Runs once the browser is signed in, before the page loads. */
  signedIn?: () => void,
): Promise<{ p: Page; posts: { url: string; body: unknown }[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
  });
  // The person's browser, signed in as `web up` does (0.4.71).
  await signIn(ctx, path.join(tmp, "home", ".den"), BASE);
  signedIn?.();
  const p = await ctx.newPage();
  const posts: { url: string; body: unknown }[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD")
      posts.push({
        url: new URL(r.url()).pathname,
        body: JSON.parse(r.postData() ?? "null"),
      });
  });
  // What's new would open over the page on a first visit.
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.goto(BASE + url);
  await p.waitForSelector(SHOWN);
  return { p, posts };
}

/** Chrome's accessible names for the pop-up's form controls. */
async function controlNames(p: Page): Promise<[string, string][]> {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Accessibility.enable");
  const { root } = (await cdp.send("DOM.getDocument")) as {
    root: { nodeId: number };
  };
  const { nodeId } = (await cdp.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: POP,
  })) as { nodeId: number };
  const roles = [
    "button",
    "radio",
    "checkbox",
    "combobox",
    "spinbutton",
    "searchbox",
    "textbox",
  ];
  const out: [string, string][] = [];
  for (const role of roles) {
    const { nodes } = (await cdp.send("Accessibility.queryAXTree", {
      nodeId,
      role,
    })) as { nodes: { ignored?: boolean; name?: { value?: string } }[] };
    for (const n of nodes)
      if (!n.ignored) out.push([role, String(n.name?.value ?? "")]);
  }
  await cdp.detach();
  return out;
}

/** The panes the pop-up's list shows, in order (a search hides some). */
const sectionIds = (p: Page) =>
  p.$$eval(`${POP} a[data-dn-pane]`, (s) =>
    s
      .filter((x) => !x.closest("[hidden]"))
      .map((x) => (x as HTMLElement).dataset.dnPane),
  );
const currentPane = (p: Page) =>
  p.evaluate(
    (pop) =>
      document
        .querySelector(`${pop} a[data-dn-pane][aria-current="true"]`)
        ?.getAttribute("data-dn-pane") ?? null,
    POP,
  );
const hitsIn = (p: Page, pane: string) =>
  p.$$eval(`${POP} [data-dn-hit="${pane}"]`, (h) =>
    h.map((x) => (x as HTMLElement).dataset.dnAt),
  );
/** Shows `id` from the pop-up's list and waits for its rows. */
async function showPane(p: Page, id: string): Promise<void> {
  await p.click(RAIL(id));
  await p.waitForSelector(`${PANE(id)}:not([hidden])`);
}

describe("the Settings page writes only what you change (R21)", () => {
  it("loading, searching, categories, hash, query, reload and back/forward write nothing", async () => {
    if (!browser) return;
    // No wait for start-up writes (den#143): the server writes nothing
    // after it answers server-info (0 files changed in 8 s, Den's own
    // state included), and changedSince leaves Den's state aside. A late
    // start-up write to a config file would show as a change, never be hidden.
    // Taken once the browser is signed in: the sign-in's own audit rows
    // (the grant, the request, its approval) are this test's setup, not
    // what loading the page writes.
    let before: Record<string, string> = {};
    const { p, posts } = await open("/settings", () => {
      before = snapshot();
    });

    // The pop-up's title, the labelled search, the pane list.
    const pop = p.locator(POP);
    expect(await pop.getByRole("heading", { level: 2 }).textContent()).toBe(
      "Settings",
    );
    const q = pop.getByRole("searchbox", { name: "Search settings" });
    expect(await q.count()).toBe(1);
    const nav = pop.getByRole("navigation", { name: "Settings" });
    expect(await nav.count()).toBe(1);
    expect(await currentPane(p)).toBe("appearance");
    expect(new URL(p.url()).searchParams.get("settings")).toBe("appearance");
    const all = [
      "appearance",
      "editor",
      "navigation",
      "graph",
      "workspace",
      "agents",
      "hub",
      "access",
      "embed",
      "secrets",
      "server",
      "cli",
      "distribution",
    ];
    expect(await sectionIds(p)).toEqual(all);

    // Search: the panes with a match stay in the list, each with its rows.
    await q.fill("terminal");
    expect(await sectionIds(p)).toEqual(expect.arrayContaining(["editor"]));
    expect(await hitsIn(p, "editor")).toEqual(
      expect.arrayContaining(["terminal"]),
    );
    await q.fill("zzzz-nothing");
    expect(await sectionIds(p)).toEqual([]);
    expect(await p.isVisible(`${POP} [data-dn-none]`)).toBe(true);
    await q.fill("");
    expect(await sectionIds(p)).toEqual(all);
    expect(await p.isVisible(`${POP} [data-dn-none]`)).toBe(false);

    // `/` focuses the search from anywhere but a field.
    await p.focus(RAIL("appearance"));
    await p.keyboard.press("/");
    expect(
      await p.evaluate(
        () => document.activeElement?.hasAttribute("data-dn-search") ?? false,
      ),
    ).toBe(true);

    // Panes: the address, aria-current, back/forward, reload.
    await showPane(p, "graph");
    expect(new URL(p.url()).searchParams.get("settings")).toBe("graph");
    expect(await currentPane(p)).toBe("graph");
    await p.goto(`${BASE}/settings?q=dark#appearance`);
    await p.waitForSelector(SHOWN);
    expect(await q.inputValue()).toBe("dark");
    expect(await currentPane(p)).toBe("appearance");
    expect(await sectionIds(p)).toEqual(expect.arrayContaining(["appearance"]));
    await p.goBack();
    await p.waitForSelector(SHOWN);
    expect(new URL(p.url()).searchParams.get("settings")).toBe("graph");
    expect(await q.inputValue()).toBe("");
    await p.goForward();
    await p.waitForSelector(SHOWN);
    expect(await q.inputValue()).toBe("dark");
    await p.reload();
    await p.waitForSelector(SHOWN);
    expect(await q.inputValue()).toBe("dark");

    // Another project's Project setup (?project=) reads, never writes.
    await p.goto(`${BASE}/?project=ws-b&settings=workspace`);
    await p.waitForSelector(`${PANE("workspace")} [data-setting]`);

    await p.waitForTimeout(300);
    expect(posts).toEqual([]);
    expect(changedSince(before)).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("a user setting changes only config/local/user.yml; the workspace editor only workspaces.yml", async () => {
    if (!browser) return;
    const { p, posts } = await open("/settings#graph");
    let before = snapshot();
    const tracked = TRACKED.map((f) => before[f]);

    // A user setting: the graph's direction (a segmented control).
    const dir = p.locator(`${POP} [data-setting="graph.direction"]`);
    await dir.getByRole("button", { name: "Left to right" }).click();
    await dir.locator(".set-saved", { hasText: "✓ Saved" }).waitFor();
    expect(posts).toEqual([
      { url: "/api/settings", body: { graph: { direction: "right" } } },
    ]);
    expect(changedSince(before)).toEqual([USER_YML]);
    expect(
      (
        yaml.parse(fs.readFileSync(path.join(tmp, USER_YML), "utf-8")) as {
          graph: unknown;
        }
      ).graph,
    ).toEqual(expect.objectContaining({ direction: "right" }));
    expect(
      await dir
        .getByRole("button", { name: "Left to right" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    // Navigation: hide a page (user.yml's shell block only); the rail follows.
    await showPane(p, "navigation");
    before = snapshot();
    posts.length = 0;
    const pages = p.locator(`${POP} [data-setting="shell.pages"]`);
    await pages.getByRole("button", { name: "Hide Tests" }).click();
    await pages.locator(".set-saved", { hasText: "✓ Saved" }).waitFor();
    expect(posts).toEqual([
      { url: "/api/settings", body: { shell: { hidden: ["tests"] } } },
    ]);
    expect(await p.$$('.den-rail [data-nav="tests"]')).toHaveLength(0);
    expect(changedSince(before)).toEqual([USER_YML]);

    // The workspace editor saves on change, like every other row, for
    // the focus workspace (ws-a). No Save button.
    await showPane(p, "workspace");
    before = snapshot();
    posts.length = 0;
    const ws = p.locator(`${POP} [data-setting="workspace.editor"]`);
    expect(await ws.locator(".set-scope").textContent()).toBe(
      "Project setup · ws-a",
    );
    expect(await ws.getByRole("button", { name: "Save" }).count()).toBe(0);
    await ws.getByRole("radio", { name: /^Default/ }).check();
    await ws.locator(".set-saved", { hasText: "✓ Saved" }).waitFor();
    expect(posts).toEqual([
      {
        url: "/api/workspaces/settings",
        body: { workspace: "ws-a", editor: null },
      },
    ]);
    // And the audit row that names the writer.
    expect(changedSince(before)).toEqual([WS_YML, "home/.den/audit.jsonl"]);
    const lastRow = JSON.parse(
      fs
        .readFileSync(path.join(tmp, "home/.den/audit.jsonl"), "utf-8")
        .trim()
        .split("\n")
        .at(-1)!,
    ) as { verb: string; detail: string };
    expect(lastRow.verb).toBe("config-write");
    expect(lastRow.detail).toMatch(/^workspaces\.yml by .+: ws-a$/);
    const wsFile = yaml.parse(
      fs.readFileSync(path.join(tmp, WS_YML), "utf-8"),
    ) as { workspaces: Record<string, { editor?: string }> };
    expect(wsFile.workspaces["ws-a"].editor).toBeUndefined();

    // The distribution's tracked config never changed.
    const now = snapshot();
    expect(TRACKED.map((f) => now[f])).toEqual(tracked);
    await p.context().close();
  }, 60_000);
});

describe("the Settings page's rows (R21)", () => {
  it("distribution rows are read-only and name the file; every row shows its scope", async () => {
    if (!browser) return;
    const { p } = await open("/settings#distribution");
    const rows = p.locator(
      `${PANE("distribution")} [data-setting][data-scope="distribution"]`,
    );
    expect(await rows.count()).toBeGreaterThanOrEqual(6);
    // No control that could write: an <output>, never an input or a button.
    expect(await rows.locator("input, select, button, textarea").count()).toBe(
      0,
    );
    const brand = p.locator(`${POP} [data-setting="distribution.brand"]`);
    expect(await brand.locator("output").textContent()).toBe("Acme");
    expect(await brand.locator(".d").textContent()).toContain(
      "Set by the distribution in config/den.yml.",
    );
    expect(await brand.locator(".set-scope").textContent()).toBe(
      "Distribution · read-only",
    );
    expect(
      await p
        .locator(`${POP} [data-setting="distribution.orgs"] output`)
        .textContent(),
    ).toBe("acme-corp: Acme, globex: globex");
    // The org default theme is a distribution row; your pick is a user row.
    await showPane(p, "appearance");
    expect(
      await p
        .locator(`${POP} [data-setting="appearance.org-theme"] .set-scope`)
        .textContent(),
    ).toBe("Distribution · read-only");
    expect(
      await p
        .locator(`${POP} [data-setting="appearance.theme"] .set-scope`)
        .textContent(),
    ).toBe("User");
    // Every pane's rows, each drawn once its pane is shown.
    for (const id of await sectionIds(p)) await showPane(p, id!);
    const scopes = await p.$$eval(`${POP} [data-setting]`, (r) =>
      r.map((x) => (x as HTMLElement).dataset.scope),
    );
    expect(scopes.length).toBeGreaterThan(0);
    expect(
      scopes.every((s) => ["user", "workspace", "distribution"].includes(s!)),
    ).toBe(true);
    await p.context().close();
  }, 30_000);

  it("MODE-5: doctor's link (?q=web.url) finds the address row; Check and save that doesn't answer saves nothing", async () => {
    if (!browser) return;
    const { p, posts } = await open("/settings?q=web.url");
    expect(await sectionIds(p)).toEqual(["server"]);
    await p.click(`${POP} [data-dn-hit="server"][data-dn-at="server.address"]`);
    const row = p.locator(`${PANE("server")} [data-setting="server.address"]`);
    await row.locator("[data-addr-now]").waitFor();
    const before = await row.locator("[data-addr-now]").textContent();
    await row.locator("[data-addr-in]").fill("https://nowhere.invalid");
    await row.getByRole("button", { name: "Check and save" }).click();
    await row.locator("[data-addr-note]:not([hidden])").waitFor();
    expect(await row.locator("[data-addr-note]").textContent()).toMatch(
      /Not saved/,
    );
    expect(posts.map((x) => x.url)).toEqual(["/api/web-url"]);
    // Not saved: the row still shows what was there.
    expect(await row.locator("[data-addr-now]").textContent()).toBe(before);
    await p.context().close();
  }, 60_000);

  it("every control is a named form element; the theme shows its swatches", async () => {
    if (!browser) return;
    const { p } = await open();
    expect(await p.$$(`${PANE("appearance")} .swatches .sw`)).toHaveLength(7);
    // Mode is a group of pressed buttons named by its label.
    expect(
      await p
        .locator(POP)
        .getByRole("group", { name: "Mode", exact: true })
        .getByRole("button")
        .count(),
    ).toBe(3);
    const unnamed: [string, string, string][] = [];
    for (const id of await sectionIds(p)) {
      await showPane(p, id!);
      for (const [role, n] of await controlNames(p))
        if (!n.trim()) unnamed.push([id!, role, n]);
    }
    expect(unnamed).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("each entry point, clicked, shows its pane with focus in the search; the rail lands on Appearance", async () => {
    if (!browser) return;
    // Old bookmarks: redirected by the server, before any page loads.
    expect(await get("/local-dev?settings=1")).toEqual({
      status: 302,
      location: "/local-dev?settings=editor",
    });
    // Each opens the pop-up over the page, on its pane, at the pane's top,
    // with focus in the search box.
    const entries: [string, (p: Page) => Promise<void>, string][] = [
      [
        "the rail's Settings item",
        (p) => p.click('.den-rail [data-nav="settings"]'),
        "appearance",
      ],
      [
        '"All settings" in the user menu (◐ ▾)',
        async (p) => {
          await p.click(".appearance-btn");
          await p
            .locator(".den-pop")
            .getByRole("menuitem", { name: "All settings" })
            .click();
        },
        "appearance",
      ],
      [
        "Project setup in the workspace's ⋯ menu",
        async (p) => {
          await p.click('#content .ws-more [data-action="toggle-svc-menu"]');
          await p
            .locator("#ws-more-menu")
            .getByRole("menuitem", { name: "Project setup" })
            .click();
        },
        "workspace",
      ],
      [
        "an old /local-dev?settings=1 link",
        async (p) => {
          await p.goto(BASE + "/local-dev?settings=1");
        },
        "editor",
      ],
    ];
    for (const [name, act, cat] of entries) {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      // Signed in, as `web up` does (0.4.71).
      await signIn(ctx, path.join(tmp, "home", ".den"), BASE);
      const p = await ctx.newPage();
      await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
      await p.goto(BASE + "/local-dev");
      await p.waitForSelector(".den-rail .den-ni");
      await p.waitForSelector("#ws-open-graph");
      await act(p);
      await p.waitForSelector(SHOWN, { timeout: 5000 });
      const landed = await p
        .waitForFunction(
          ({ c, pop }) => {
            const dlg = document.querySelector(pop);
            const sec = dlg?.querySelector(`section[data-dn-pane="${c}"]`);
            const shown = [
              ...(dlg?.querySelectorAll("section[data-dn-pane]") ?? []),
            ].filter((s) => !(s as HTMLElement).hidden);
            return (
              !!sec &&
              shown.length === 1 &&
              shown.includes(sec) &&
              dlg
                ?.querySelector('a[data-dn-pane][aria-current="true"]')
                ?.getAttribute("data-dn-pane") === c &&
              new URLSearchParams(location.search).get("settings") === c &&
              sec.parentElement!.scrollTop === 0 &&
              !!document.activeElement?.hasAttribute("data-dn-search")
            );
          },
          { c: cat, pop: POP },
          { timeout: 3000 },
        )
        .then(() => "ok")
        .catch(async () =>
          JSON.stringify(
            await p.evaluate((pop) => {
              const dlg = document.querySelector(pop);
              return {
                url: location.pathname + location.search + location.hash,
                focus: document.activeElement?.outerHTML.slice(0, 80),
                current: dlg
                  ?.querySelector('a[data-dn-pane][aria-current="true"]')
                  ?.getAttribute("data-dn-pane"),
              };
            }, POP),
          ),
        );
      expect({ name, landed }).toEqual({ name, landed: "ok" });
      expect(
        await p.locator(POP).getByRole("heading", { level: 2 }).textContent(),
      ).toBe("Settings");
      await ctx.close();
    }
    // The rail marks Settings while the pop-up is open.
    const { p } = await open("/settings#editor");
    expect(
      await p.getAttribute('.den-rail [data-nav="settings"]', "aria-current"),
    ).toBe("page");
    await p.context().close();
  }, 90_000);
});

describe("the current category (SA's dev.20 run)", () => {
  it("#distribution, or a click on the last short section, marks it current after the scroll settles", async () => {
    if (!browser) return;
    // Wait for the condition, never a fixed time: `id` is marked and its
    // pane is the one shown.
    const settledOn = async (p: Page, id: string) => {
      await p
        .waitForFunction(
          ({ want, pop }) => {
            const dlg = document.querySelector(pop);
            const cur = dlg
              ?.querySelector('a[data-dn-pane][aria-current="true"]')
              ?.getAttribute("data-dn-pane");
            const sec = dlg?.querySelector(`section[data-dn-pane="${want}"]`);
            return cur === want && !!sec && !(sec as HTMLElement).hidden;
          },
          { want: id, pop: POP },
          // Only how long before it reports what was marked (3 waits
          // within the test's 30 s); passing never waits for it.
          { polling: 100, timeout: 8000 },
        )
        .catch(() => undefined);
      return { id, current: await currentPane(p) };
    };
    const last = async (p: Page) => (await sectionIds(p)).at(-1)!;
    const { p } = await open("/settings#distribution");
    const end = await last(p);
    expect(await settledOn(p, end)).toEqual({ id: end, current: end });
    // A click on the one before, then the last: each is marked.
    const ids = await sectionIds(p);
    for (const id of [ids.at(-2)!, ids.at(-1)!]) {
      await p.click(RAIL(id));
      expect(await settledOn(p, id)).toEqual({ id, current: id });
    }
    await p.context().close();
  }, 30_000);
});

/** Records every pane marked current in the pop-up's list from now on. */
const watchMarks = (p: Page) =>
  p.evaluate((pop) => {
    const w = window as unknown as { marks: string[] };
    w.marks = [];
    const nav = document.querySelector(`${pop} nav`)!;
    new MutationObserver(() => {
      const cur = nav
        .querySelector('[aria-current="true"]')
        ?.getAttribute("data-dn-pane");
      if (cur && w.marks.at(-1) !== cur) w.marks.push(cur);
    }).observe(nav, {
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-current"],
    });
  }, POP);
const marksOf = (p: Page) =>
  p.evaluate(() => (window as unknown as { marks: string[] }).marks);
const markedLast = (p: Page, id: string) =>
  p.waitForFunction(
    (want) => (window as unknown as { marks: string[] }).marks.at(-1) === want,
    id,
    { timeout: 5000 },
  );

describe("aria-current holds your pick while the page scrolls (SA's dev.21 run)", () => {
  it("a click or Enter on a category marks only it during the smooth scroll, then the spy resumes", async () => {
    if (!browser) return;
    const { p } = await open("/settings");
    const ids = await sectionIds(p);
    // From the top, a click on a pane far down the list: none of the
    // panes between is marked.
    const far = ids.at(-2)!;
    await watchMarks(p);
    await p.click(RAIL(far));
    await markedLast(p, far);
    expect(await marksOf(p)).toEqual([far]);
    // Back up with Enter on the first: the same.
    await watchMarks(p);
    await p.focus(RAIL(ids[0]!));
    await p.keyboard.press("Enter");
    await markedLast(p, ids[0]!);
    expect(await marksOf(p)).toEqual([ids[0]]);
    // Then the arrow keys move aria-current, one pane at a time.
    await watchMarks(p);
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("ArrowDown");
    await markedLast(p, ids[2]!);
    expect(await marksOf(p)).toEqual([ids[1], ids[2]]);
    await p.context().close();
  }, 30_000);
});

describe("den#143: the page grows while it scrolls to your pick", () => {
  it("you still land on the category you picked, and only it is marked", async () => {
    if (!browser) return;
    const { p } = await open("/settings");
    const ids = await sectionIds(p);
    const far = ids.at(-2)!;
    await watchMarks(p);
    await p.click(RAIL(far));
    // Rows in it load late, after it is shown (the page grew ~1600px).
    await p.waitForTimeout(80);
    await p.evaluate((sel) => {
      const grow = document.createElement("div");
      grow.style.height = "1600px";
      const body = document.querySelector(sel)!.lastElementChild!;
      body.insertBefore(grow, body.firstChild);
    }, PANE(far));
    await p.waitForFunction(
      (sel) => {
        const w = window as unknown as { y?: number; still?: number };
        const y = document.querySelector(sel)!.parentElement!.scrollTop;
        w.still = w.y === y ? (w.still ?? 0) + 1 : 0;
        w.y = y;
        return w.still > 15;
      },
      PANE(far),
      { polling: 100, timeout: 8000 },
    );
    expect(await marksOf(p)).toEqual([far]);
    // Where a pick puts a pane: its heading at the top of the pane area.
    const off = await p.evaluate((sel) => {
      const sec = document.querySelector(sel)!;
      const sc = sec.parentElement!;
      return Math.abs(
        sec.querySelector("h3")!.getBoundingClientRect().top -
          sc.getBoundingClientRect().top,
      );
    }, PANE(far));
    expect(off).toBeLessThan(40);
    await p.context().close();
  }, 30_000);
});

describe("R21a (Ward QA 2026-11-05): the search and the category list stay put", () => {
  it("scrolled to the foot, the search box and the categories are still in view, below the bar, and the search still clicks", async () => {
    if (!browser) return;
    const { p } = await open("/?settings=agents");
    const at = () =>
      p.evaluate(
        ({ pop, sel }) => {
          const dlg = document.querySelector(pop)!;
          const r = (el: Element) => el.getBoundingClientRect();
          const sc = document.querySelector(sel)!.parentElement!;
          const q = r(dlg.querySelector("[data-dn-search]")!);
          const nav = r(dlg.querySelector("nav")!);
          return {
            scroll: sc.scrollTop,
            top: Math.round(r(dlg).top),
            q: Math.round(q.top),
            qBottom: Math.round(q.bottom),
            ph: Math.round(r(dlg.querySelector("h2")!).bottom),
            nav: Math.round(nav.top),
            navBottom: Math.round(nav.bottom),
          };
        },
        { pop: POP, sel: PANE("agents") },
      );
    const t0 = await at();
    await p.evaluate((sel) => {
      const c = document.querySelector(sel)!.parentElement!;
      c.scrollTop = c.scrollHeight;
    }, PANE("agents"));
    await p.waitForTimeout(300);
    const t1 = await at();
    expect(t1.scroll).toBeGreaterThan(300);
    // The search: in view, in the pop-up, where it was.
    expect(t1.q).toBeGreaterThanOrEqual(t1.top);
    expect(Math.abs(t1.q - t0.q)).toBeLessThanOrEqual(20);
    // The pane list: in view, below the title, not under it.
    expect(t1.nav).toBeGreaterThanOrEqual(t1.ph);
    expect(t1.navBottom).toBeLessThanOrEqual(900);
    // Nothing covers the search: a real click types into it.
    await p.click(`${POP} [data-dn-search]`);
    await p.keyboard.type("dock");
    await p.waitForFunction(
      (pop) =>
        !!document.querySelector(
          `${pop} [data-dn-hit][data-dn-at="shell.dock"]`,
        ),
      POP,
    );
    await p.context().close();
  }, 30_000);
});

describe("one h1 per page (the brand is not a heading)", () => {
  it("/settings and /services each have exactly one h1, the page's own, in main", async () => {
    if (!browser) return;
    for (const [url, title] of [
      ["/settings", null],
      ["/services", "Services"],
    ] as const) {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      // Signed in, as `web up` does (0.4.71).
      await signIn(ctx, path.join(tmp, "home", ".den"), BASE);
      const p = await ctx.newPage();
      await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
      await p.goto(BASE + url);
      await p.waitForSelector(".den-rail .den-ni");
      // Settings opens over the page behind it: that page's one h1 stays
      // the only one, and the pop-up's title is an h2.
      if (!title) await p.waitForSelector(SHOWN);
      const h1s = await p.$$eval("h1", (hs) =>
        hs.map((h) => ({
          text: (h.textContent ?? "").trim(),
          inMain: !!h.closest("#den-content"),
        })),
      );
      expect({ url, h1s }).toEqual({
        url,
        h1s: [{ text: title ?? expect.any(String), inMain: true }],
      });
      if (!title) {
        expect(await p.locator(`${POP} h1`).count()).toBe(0);
        expect(
          await p.locator(POP).getByRole("heading", { level: 2 }).textContent(),
        ).toBe("Settings");
      }
      // The brand title is still drawn, as text.
      expect(await p.locator(".den-top .den-title").count()).toBe(1);
      await ctx.close();
    }
  }, 30_000);
});
