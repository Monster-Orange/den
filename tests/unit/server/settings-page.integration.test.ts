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
import { boxOwnPort } from "@monster-orange/den/pw-guard";
import { openSettingRow, pressFooterSave } from "./helpers/settings-popup.js";

const ENGINE = process.cwd();
const PORT = 23876 + Math.floor(Math.random() * 1000);
const BASE = `http://127.0.0.1:${PORT}`;
boxOwnPort(PORT);
let tmp: string;
let dist: string;
let server: ChildProcess | null = null;
let browser: Browser | null = null;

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

function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) walk(abs);
      else if (e.isFile()) {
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
const GRAPH_CACHE = path.join("dist", "config", "local", ".graph-cache.json");
const USER_YML = path.join("dist", "config", "local", "user.yml");
const WS_YML = path.join("dist", "config", "local", "workspaces.yml");
const TRACKED = [
  path.join("dist", "den.yml"),
  path.join("dist", "config", "den.yml"),
];
const STATE = "home/.den/";
const AUDIT = "home/.den/audit.jsonl";
const changedSince = (before: Record<string, string>) => {
  const after = snapshot();
  return Object.keys({ ...before, ...after })
    .filter((f) => !f.startsWith(STATE) || f === AUDIT)
    .filter((f) => f !== GRAPH_CACHE)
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
      /* empty */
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

async function open(
  url: string,
  signedIn?: () => void,
  onPage?: (p: Page) => void,
): Promise<{ p: Page; posts: { url: string; body: unknown }[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  await signIn(ctx, path.join(tmp, "home", ".den"), BASE);
  signedIn?.();
  const p = await ctx.newPage();
  onPage?.(p);
  const posts: { url: string; body: unknown }[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD")
      posts.push({
        url: new URL(r.url()).pathname,
        body: JSON.parse(r.postData() ?? "null"),
      });
  });
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.goto(BASE + url);
  await settled(p);
  return { p, posts };
}

async function settled(p: Page): Promise<void> {
  await p.waitForFunction(
    () => {
      const pane = document.querySelector(
        "dialog[open] section[data-pane]:not([hidden])",
      );
      const b = pane?.lastElementChild;
      return (
        !!b &&
        !b.hasAttribute("data-dn-load") &&
        !b.hasAttribute("data-dn-lazy") &&
        b.children.length > 0
      );
    },
    undefined,
    { timeout: 20_000 },
  );
}

const openPane = (p: Page) =>
  p.getAttribute("dialog[open] section[data-pane]:not([hidden])", "data-pane");

describe("the old /settings links open the Settings pop-up", () => {
  it("/settings, its #category and its project go to the pop-up at that pane and project", async () => {
    if (!browser) return;
    for (const [from, pane, project] of [
      ["/settings", "general", null],
      ["/settings#server", "server", null],
      ["/settings?ws=ws-b#general", "general", "ws-b"],
    ] as const) {
      const { p } = await open(from);
      const to = new URL(p.url());
      expect({
        from,
        path: to.pathname,
        pane: to.searchParams.get("settings"),
        project: to.searchParams.get("project"),
      }).toEqual({ from, path: "/", pane, project });
      expect(await openPane(p)).toBe(pane);
      await p.context().close();
    }
  }, 120_000);

  it("every query parameter goes through; ws= becomes project=; the hash stays out of the query", async () => {
    if (!browser) return;
    for (const [from, want] of [
      [
        "/settings?alpha=1&beta=two#server",
        { settings: "server", alpha: "1", beta: "two" },
      ],
      [
        "/settings?ws=ws-b&gamma=3#general",
        { settings: "general", project: "ws-b", gamma: "3" },
      ],
      ["/settings?delta=4", { settings: "general", delta: "4" }],
    ] as const) {
      const landed: string[] = [];
      const { p } = await open(from, undefined, (pg) =>
        pg.on("request", (r) => {
          if (r.isNavigationRequest() && new URL(r.url()).pathname === "/")
            landed.push(r.url());
        }),
      );
      const to = new URL(landed[0] ?? p.url());
      expect({
        from,
        path: to.pathname,
        query: Object.fromEntries(to.searchParams),
        hash: new URL(p.url()).hash,
      }).toEqual({ from, path: "/", query: want, hash: "" });
      await p.context().close();
    }
  }, 120_000);

  it.each([
    ["connected", "Connected to Hub."],
    ["failed", "Connect didn't finish: press Connect again."],
  ])(
    "/settings?hub=%s#agents.hub shows the Hub connect result in the pop-up's Hub row",
    async (hub, said) => {
      if (!browser) return;
      const { p } = await open(`/settings?hub=${hub}#agents.hub`);
      const row = p.locator('dialog[open] [data-entry="agents.hub"]').first();
      await row.waitFor({ timeout: 20_000 });
      await p
        .locator('dialog[open] [data-entry="agents.hub"]', { hasText: said })
        .first()
        .waitFor({ timeout: 20_000 })
        .catch(() => {});
      expect((await row.textContent()) ?? "").toContain(said);
      expect(new URL(p.url()).searchParams.get("hub")).toBeNull();
      await p.context().close();
    },
    120_000,
  );
});

describe("Settings writes only what you change (R21)", () => {
  it("opening it, every pane at each level, reload and back/forward write nothing", async () => {
    if (!browser) return;
    let before: Record<string, string> = {};
    const { p, posts } = await open("/?settings=general", () => {
      before = snapshot();
    });
    for (const url of [
      "/?settings=general",
      "/?settings=projects",
      "/?settings=general&project=ws-a",
    ]) {
      await p.goto(BASE + url);
      await settled(p);
      const panes = await p.$$eval("dialog[open] a[data-pane]", (a) =>
        a.map((x) => (x as HTMLElement).dataset.pane ?? ""),
      );
      expect(panes.length).toBeGreaterThan(0);
      for (const pane of panes) {
        await p.click(`dialog[open] a[data-pane="${pane}"]`);
        await settled(p);
        expect(await openPane(p)).toBe(pane);
        expect(
          await p
            .locator('dialog[open] a[data-pane][aria-current="true"]')
            .evaluateAll((a) => a.map((x) => (x as HTMLElement).dataset.pane)),
        ).toEqual([pane]);
      }
    }
    await p.goto(BASE + "/?settings=general");
    await settled(p);
    const q = p.locator("dialog[open]").getByRole("searchbox");
    expect(await q.count()).toBe(1);
    await q.fill("terminal");
    await p.waitForTimeout(300);
    expect(
      await p.locator("dialog[open] a[data-pane]:visible").count(),
    ).toBeGreaterThan(0);
    await q.fill("zzzz-nothing");
    await p.waitForTimeout(300);
    expect(await p.locator("dialog[open] a[data-pane]:visible").count()).toBe(
      0,
    );
    expect(await p.locator("dialog[open] [data-dn-none]").isVisible()).toBe(
      true,
    );
    expect(
      await p.locator("dialog[open] [data-dn-none]").textContent(),
    ).toContain("zzzz-nothing");
    await q.fill("");
    expect(await p.locator("dialog[open] [data-dn-none]").isVisible()).toBe(
      false,
    );
    await p.locator("dialog[open] a[data-pane]").first().focus();
    await p.keyboard.press("/");
    expect(await q.evaluate((el) => document.activeElement === el)).toBe(true);
    await q.fill("");
    await p.goto(BASE + "/?settings=general&project=ws-b");
    await settled(p);
    expect(new URL(p.url()).searchParams.get("project")).toBe("ws-b");
    await p.reload();
    await settled(p);
    await p.goBack();
    await settled(p);
    await p.goForward();
    await settled(p);
    await p.waitForTimeout(300);
    expect(posts).toEqual([]);
    expect(changedSince(before)).toEqual([]);
    await p.context().close();
  }, 180_000);
});

describe("one h1 per page (the brand is not a heading)", () => {
  it("/services has exactly one h1, the page's own, in main", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await signIn(ctx, path.join(tmp, "home", ".den"), BASE);
    const p = await ctx.newPage();
    await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
    await p.goto(BASE + "/services");
    await p.waitForSelector(".den-rail .den-ni");
    const h1s = await p.$$eval("h1", (hs) =>
      hs.map((h) => ({
        text: (h.textContent ?? "").trim(),
        inMain: !!h.closest("#den-content"),
      })),
    );
    expect(h1s).toEqual([{ text: "Services", inMain: true }]);
    expect(await p.locator(".den-top .den-title").count()).toBe(1);
    await ctx.close();
  }, 30_000);
});

describe("Settings opens while config/den.yml is invalid", () => {
  it("/settings, and the config error page, still open the pop-up, so the config can be fixed there", async () => {
    if (!browser) return;
    const file = path.join(dist, "config", "den.yml");
    const good = fs.readFileSync(file, "utf-8");
    const bad = yaml.parse(good) as Record<string, unknown>;
    bad.orgs = { north: { sources: [{ host: "github", owner: "a_c" }] } };
    fs.writeFileSync(file, yaml.stringify(bad));
    try {
      const { p } = await open("/settings");
      expect(new URL(p.url()).searchParams.get("settings")).toBe("general");
      expect(await openPane(p)).toBe("general");
      const again = await p.goto(BASE + "/?settings=server");
      expect(again?.status()).toBe(422);
      await settled(p);
      expect(await openPane(p)).toBe("server");
      await p.context().close();
    } finally {
      fs.writeFileSync(file, good);
    }
  }, 60_000);
});

describe("openSettingRow opens one setting's row in the pop-up", () => {
  it("server.address, and a project's workspace.name", async () => {
    if (!browser) return;
    const { p } = await open("/?settings=general");
    const row = await openSettingRow(p, BASE, "server.address");
    expect(await row.isVisible()).toBe(true);
    const name = await openSettingRow(p, BASE, "workspace.name", {
      project: "ws-a",
    });
    expect(await name.isVisible()).toBe(true);
    await p.context().close();
  }, 60_000);
});

describe("a link to one setting lands on its row", () => {
  it("/settings#server.address opens Server with focus in Den's address", async () => {
    if (!browser) return;
    const { p } = await open("/settings#server.address");
    expect(await openPane(p)).toBe("general");
    await p.waitForFunction(
      () => !!document.activeElement?.closest('[data-entry="server.address"]'),
      undefined,
      { timeout: 5_000 },
    );
    await p.context().close();
  }, 60_000);
});

describe("Settings' search reads each setting's keywords", () => {
  it("the outline on a picked setting stays clear of the next label", async () => {
    if (!browser) return;
    const { p } = await open("/?settings=general");
    await p.locator("dialog[open]").getByRole("searchbox").fill("port");
    await p.waitForTimeout(300);
    await p.locator("dialog[open] a[data-entry]").first().click();
    await p.locator("dialog[open] [data-entry].dn-flash").waitFor();
    const gap = await p.evaluate(() => {
      const el = document.querySelector("dialog[open] [data-entry].dn-flash")!;
      const cs = getComputedStyle(el);
      const grow = parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth);
      const label = el.nextElementSibling?.querySelector("label, .dn-k-l");
      return label
        ? label.getBoundingClientRect().top -
            (el.getBoundingClientRect().bottom + grow)
        : 99;
    });
    expect(gap).toBeGreaterThanOrEqual(2);
    await p.context().close();
  }, 60_000);

  it("a section found by a hidden keyword lists the setting that has it", async () => {
    if (!browser) return;
    const { p } = await open("/?settings=general");
    await p.locator("dialog[open]").getByRole("searchbox").fill("port");
    await p.waitForTimeout(300);
    const section = p
      .locator('dialog[open] a[data-pane="general"]:not([data-entry])')
      .first();
    const hit = p
      .locator('dialog[open] a[data-entry="server.address_check_timeout"]')
      .first();
    expect(await section.isVisible()).toBe(true);
    expect(await hit.isVisible()).toBe(true);
    await p.context().close();
  }, 60_000);

  it('"revoke", a keyword of Server\'s CI runner tokens and in no label, finds Tests', async () => {
    if (!browser) return;
    const { p } = await open("/?settings=general");
    const row = p.locator('dialog[open] a[data-pane="tests"]').first();
    expect(await row.isVisible()).toBe(true);
    await p.locator("dialog[open]").getByRole("searchbox").fill("revoke");
    await p.waitForTimeout(300);
    expect(await row.isVisible()).toBe(true);
    await p.locator("dialog[open]").getByRole("searchbox").fill("zzzz-nothing");
    await p.waitForTimeout(300);
    expect(await row.isVisible()).toBe(false);
    await p.context().close();
  }, 60_000);
});

async function controlNames(p: Page): Promise<[string, string][]> {
  const cdp = await p.context().newCDPSession(p);
  const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as {
    nodes: {
      ignored?: boolean;
      role?: { value?: string };
      name?: { value?: string };
    }[];
  };
  await cdp.detach();
  const roles = [
    "button",
    "radio",
    "checkbox",
    "combobox",
    "spinbutton",
    "searchbox",
    "textbox",
    "switch",
  ];
  return nodes
    .filter((n) => !n.ignored && roles.includes(n.role?.value ?? ""))
    .map((n) => [n.role!.value!, String(n.name?.value ?? "")]);
}
const saved = (p: Page, url: string) =>
  p.waitForResponse(
    (r) => new URL(r.url()).pathname === url && r.request().method() === "POST",
  );
const paneRows = (p: Page) =>
  p.locator(
    "dialog[open] section[data-pane]:not([hidden]) > :last-child > [data-entry]",
  );

describe("Settings writes only the file a setting lives in (R21)", () => {
  it("a user setting changes only config/local/user.yml; a project's editor only workspaces.yml", async () => {
    if (!browser) return;
    const { p, posts } = await open("/?settings=graph.direction");
    let before = snapshot();
    const tracked = TRACKED.map((f) => before[f]);

    const dir = p.locator('dialog[open] [data-entry="graph.direction"]');
    let done = saved(p, "/api/settings");
    await dir.getByRole("radio", { name: "Left to right" }).check();
    expect(posts).toEqual([]);
    await pressFooterSave(p);
    expect((await done).ok()).toBe(true);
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
      await dir.getByRole("radio", { name: "Left to right" }).isChecked(),
    ).toBe(true);

    before = snapshot();
    posts.length = 0;
    await p.goto(BASE + "/?settings=shell.pages");
    await settled(p);
    const pages = p.locator('dialog[open] [data-entry="shell.pages"]');
    done = saved(p, "/api/settings");
    await pages.getByRole("switch", { name: "Shown: Logs" }).uncheck();
    expect(posts).toEqual([]);
    await pressFooterSave(p);
    expect((await done).ok()).toBe(true);
    expect(posts).toEqual([
      { url: "/api/settings", body: { shell: { hidden: ["logs"] } } },
    ]);
    await p.waitForFunction(
      () => !document.querySelector('#den-rail [data-nav="logs"]'),
    );
    expect(changedSince(before)).toEqual([USER_YML]);

    await p.goto(BASE + "/?settings=workspace.editor&project=ws-a");
    await settled(p);
    before = snapshot();
    posts.length = 0;
    const ws = p.locator('dialog[open] [data-entry="workspace.editor|editor"]');
    await ws.waitFor();
    expect(new URL(p.url()).searchParams.get("project")).toBe("ws-a");
    expect(await ws.getAttribute("data-scope")).toBe("workspace");
    expect(await ws.getByRole("button", { name: "Save" }).count()).toBe(0);
    done = saved(p, "/api/workspaces/settings");
    await ws.getByRole("radio", { name: /^Default/ }).check();
    expect(posts).toEqual([]);
    await pressFooterSave(p);
    expect((await done).ok()).toBe(true);
    expect(posts).toEqual([
      {
        url: "/api/workspaces/settings",
        body: { workspace: "ws-a", editor: null },
      },
    ]);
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

    const now = snapshot();
    expect(TRACKED.map((f) => now[f])).toEqual(tracked);
    await p.context().close();
  }, 90_000);
});

describe("Settings' rows (R21)", () => {
  it("the read-only rows and their two sections are gone; every row carries its scope", async () => {
    if (!browser) return;
    const { p } = await open("/?settings=general");
    for (const pane of ["distribution", "cli"])
      expect(
        await p.locator(`dialog[open] a[data-pane="${pane}"]`).count(),
      ).toBe(0);
    for (const id of [
      "distribution.brand",
      "distribution.orgs",
      "appearance.org-theme",
      "cli.web_port",
    ])
      expect(await p.locator(`dialog[open] [data-entry="${id}"]`).count()).toBe(
        0,
      );
    await p.goto(BASE + "/?settings=appearance.theme");
    await settled(p);
    expect(
      await p
        .locator('dialog[open] [data-entry="appearance.theme"]')
        .getAttribute("data-scope"),
    ).toBe("user");
    const all = await paneRows(p).evaluateAll((r) =>
      r.map((x) => (x as HTMLElement).dataset.scope),
    );
    expect(
      all.every((s) => ["user", "workspace", "distribution"].includes(s!)),
    ).toBe(true);
    await p.context().close();
  }, 60_000);

  it("MODE-5: doctor's link (?q=web.url) finds the address row; Check and save that doesn't answer saves nothing", async () => {
    if (!browser) return;
    const { p, posts } = await open("/settings?q=web.url");
    const row = p.locator('dialog[open] [data-entry="server.address"]');
    await row.waitFor();
    expect(
      await p
        .locator("dialog[open] section[data-pane]:not([hidden])")
        .getAttribute("data-pane"),
    ).toBe("general");
    const status = row.locator('[role="status"]:not([aria-live])');
    const before = await status.textContent();
    await row.getByRole("textbox").fill("https://nowhere.invalid");
    await row.locator('button[type="submit"]').click();
    await p.waitForFunction(
      (el) => /Not saved/.test(el?.textContent ?? ""),
      await row.elementHandle(),
    );
    expect(posts.map((x) => x.url)).toEqual(["/api/web-url"]);
    expect(await status.textContent()).toBe(before);
    await p.context().close();
  }, 60_000);

  it("every control is a named form element; the theme shows its swatches", async () => {
    if (!browser) return;
    const { p } = await open("/?settings=general");
    const panes = await p
      .locator("dialog[open] a[data-pane]")
      .evaluateAll((a) => a.map((x) => (x as HTMLElement).dataset.pane!));
    expect(panes.length).toBeGreaterThan(3);
    for (const pane of panes) {
      await p.goto(BASE + `/?settings=${pane}`);
      await settled(p);
      const unnamed = (await controlNames(p)).filter(([, n]) => !n.trim());
      expect([pane, unnamed]).toEqual([pane, []]);
    }
    await p.goto(BASE + "/?settings=appearance.theme");
    await settled(p);
    expect(
      await p
        .locator(
          'dialog[open] [data-dn-preview="appearance.theme"] [role="img"] > *',
        )
        .count(),
    ).toBe(7);
    expect(
      await p
        .locator("dialog[open]")
        .getByRole("radiogroup", { name: "Mode", exact: true })
        .getByRole("radio")
        .count(),
    ).toBe(3);
    await p.context().close();
  }, 120_000);
});
