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
import { openSettingRow } from "./helpers/settings-popup.js";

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
const STATE = "home/.den/";
const AUDIT = "home/.den/audit.jsonl";
const changedSince = (before: Record<string, string>) => {
  const after = snapshot();
  return Object.keys({ ...before, ...after })
    .filter((f) => !f.startsWith(STATE) || f === AUDIT)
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
): Promise<{ p: Page; posts: { url: string; body: unknown }[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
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
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.goto(BASE + url);
  if (url === "/services") await p.waitForSelector("[data-nav]");
  else await settled(p);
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
      }
    }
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
    expect(await openPane(p)).toBe("server");
    await p.waitForFunction(
      () => !!document.activeElement?.closest('[data-entry="server.address"]'),
      undefined,
      { timeout: 5_000 },
    );
    await p.context().close();
  }, 60_000);
});

describe("the rail marks the open pop-up", () => {
  const lit = (p: Page) =>
    p.$$eval('[data-nav][aria-current="page"]', (a) =>
      a.map((x) => (x as HTMLElement).dataset.nav),
    );
  it("Settings, then Account, are the rail's current item while open; closing gives it back to the page", async () => {
    if (!browser) return;
    const { p } = await open("/services");
    const page = await lit(p);
    expect(page.length).toBe(1);
    await p.goto(BASE + "/services?settings=general");
    await settled(p);
    await p.waitForFunction(
      () =>
        document
          .querySelector('[data-nav="settings"]')
          ?.getAttribute("aria-current") === "page",
    );
    expect(await lit(p)).toEqual(["settings"]);
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.querySelector("dialog[open]"));
    expect(await lit(p)).toEqual(page);
    await p.goto(BASE + "/services?account=profile");
    await settled(p);
    await p.waitForFunction(
      () =>
        document
          .querySelector('[data-nav="identity"]')
          ?.getAttribute("aria-current") === "page",
    );
    expect(await lit(p)).toEqual(["identity"]);
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.querySelector("dialog[open]"));
    expect(await lit(p)).toEqual(page);
    await p.context().close();
  }, 60_000);
});

describe("Settings' search reads each setting's keywords", () => {
  it('"revoke", a keyword of Server\'s CI runner tokens and in no label, finds Server', async () => {
    if (!browser) return;
    const { p } = await open("/?settings=general");
    const row = p.locator('dialog[open] a[data-pane="server"]').first();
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
