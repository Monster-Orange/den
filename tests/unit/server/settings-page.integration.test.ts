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
  url = "/settings",
  signedIn?: () => void,
): Promise<{ p: Page; posts: { url: string; body: unknown }[] }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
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
  await p.waitForSelector("#set-body section");
  return { p, posts };
}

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
  ];
  return nodes
    .filter((n) => !n.ignored && roles.includes(n.role?.value ?? ""))
    .map((n) => [n.role!.value!, String(n.name?.value ?? "")]);
}

const sectionIds = (p: Page) =>
  p.$$eval("#set-body section", (s) =>
    s.map((x) => (x as HTMLElement).dataset.cat),
  );

describe("the Settings page writes only what you change (R21)", () => {
  it("loading, searching, categories, hash, query, reload and back/forward write nothing", async () => {
    if (!browser) return;
    let before: Record<string, string> = {};
    const { p, posts } = await open("/settings", () => {
      before = snapshot();
    });

    expect(await p.textContent(".ph h1")).toBe("Settings");
    const q = p.getByRole("searchbox", { name: "Search settings" });
    expect(await q.count()).toBe(1);
    const nav = p.getByRole("navigation", { name: "Settings categories" });
    expect(await nav.count()).toBe(1);
    expect(
      await nav.locator('[aria-current="true"]').getAttribute("data-cat"),
    ).toBe("appearance");
    expect(await sectionIds(p)).toEqual([
      "appearance",
      "editor",
      "navigation",
      "graph",
      "workspace",
      "agents",
      "hub",
      "notifications",
      "access",
      "embed",
      "secrets",
      "server",
      "cli",
      "distribution",
    ]);

    expect(await p.getAttribute("#set-count", "aria-live")).toBe("polite");
    await q.fill("terminal");
    expect(await sectionIds(p)).toEqual(["editor", "agents", "server", "cli"]);
    expect(await p.textContent("#set-count")).toBe("17 settings match");
    expect(new URL(p.url()).searchParams.get("q")).toBe("terminal");
    expect(
      await p.$$eval("#cat-editor .set-row", (r) =>
        r.map((x) => (x as HTMLElement).dataset.setting),
      ),
    ).toEqual(["terminal"]);
    await q.fill("zzzz-nothing");
    expect(await p.textContent("#set-count")).toBe("No settings match");
    expect(await p.isVisible("#set-empty")).toBe(true);
    await p.click("#set-empty [data-clear]");
    expect(await q.inputValue()).toBe("");
    expect(new URL(p.url()).searchParams.has("q")).toBe(false);

    await p.click(".ph h1");
    await p.keyboard.press("/");
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("set-q");

    await nav.getByRole("link", { name: "Graph" }).click();
    expect(new URL(p.url()).hash).toBe("#graph");
    expect(
      await nav.locator('[aria-current="true"]').getAttribute("data-cat"),
    ).toBe("graph");
    await p.goto(`${BASE}/settings?q=dark#appearance`);
    await p.waitForSelector("#set-body section");
    expect(await q.inputValue()).toBe("dark");
    expect(await sectionIds(p)).toEqual(["appearance"]);
    await p.goBack();
    await p.waitForSelector("#set-body section");
    expect(new URL(p.url()).hash).toBe("#graph");
    expect(await q.inputValue()).toBe("");
    await p.goForward();
    await p.waitForSelector("#set-body section");
    expect(await q.inputValue()).toBe("dark");
    await p.evaluate(() => {
      location.hash = "#editor";
    });
    await p.waitForTimeout(100);
    await p.reload();
    await p.waitForSelector("#set-body section");
    expect(await q.inputValue()).toBe("dark");

    await q.fill("");
    await p.selectOption("#set-ws", "ws-b");
    await p.waitForTimeout(200);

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

    const dir = p.locator('[data-setting="graph.direction"]');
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

    before = snapshot();
    posts.length = 0;
    const pages = p.locator('[data-setting="shell.pages"]');
    await pages.getByRole("button", { name: "Hide Tests" }).click();
    await pages.locator(".set-saved", { hasText: "✓ Saved" }).waitFor();
    expect(posts).toEqual([
      { url: "/api/settings", body: { shell: { hidden: ["tests"] } } },
    ]);
    expect(await p.$$('.den-rail [data-nav="tests"]')).toHaveLength(0);
    expect(changedSince(before)).toEqual([USER_YML]);

    before = snapshot();
    posts.length = 0;
    const ws = p.locator('[data-setting="workspace.editor"]');
    expect(await p.inputValue("#set-ws")).toBe("ws-a");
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
  }, 60_000);
});

describe("the Settings page's rows (R21)", () => {
  it("distribution rows are read-only and name the file; every row shows its scope", async () => {
    if (!browser) return;
    const { p } = await open("/settings#distribution");
    const rows = p.locator('#set-body .set-row[data-scope="distribution"]');
    expect(await rows.count()).toBeGreaterThanOrEqual(6);
    expect(await rows.locator("input, select, button, textarea").count()).toBe(
      0,
    );
    const brand = p.locator('[data-setting="distribution.brand"]');
    expect(await brand.locator("output").textContent()).toBe("Acme");
    expect(await brand.locator(".d").textContent()).toContain(
      "Set by the distribution in config/den.yml.",
    );
    expect(await brand.locator(".set-scope").textContent()).toBe(
      "Distribution · read-only",
    );
    expect(
      await p
        .locator('[data-setting="distribution.orgs"] output')
        .textContent(),
    ).toBe("acme-corp: Acme, globex: globex");
    expect(
      await p
        .locator('[data-setting="appearance.org-theme"] .set-scope')
        .textContent(),
    ).toBe("Distribution · read-only");
    expect(
      await p
        .locator('[data-setting="appearance.theme"] .set-scope')
        .textContent(),
    ).toBe("User");
    const scopes = await p.$$eval("#set-body .set-row", (r) =>
      r.map((x) => (x as HTMLElement).dataset.scope),
    );
    expect(
      scopes.every((s) => ["user", "workspace", "distribution"].includes(s!)),
    ).toBe(true);
    await p.context().close();
  }, 30_000);

  it("MODE-5: doctor's link (?q=web.url) finds the address row; Check and save that doesn't answer saves nothing", async () => {
    if (!browser) return;
    const { p, posts } = await open("/settings?q=web.url");
    expect(await sectionIds(p)).toEqual(["server"]);
    const row = p.locator('[data-setting="server.address"]');
    await row.locator("[data-addr-now]").waitFor();
    const before = await row.locator("[data-addr-now]").textContent();
    await row.locator("[data-addr-in]").fill("https://nowhere.invalid");
    await row.getByRole("button", { name: "Check and save" }).click();
    await row.locator("[data-addr-note]:not([hidden])").waitFor();
    expect(await row.locator("[data-addr-note]").textContent()).toMatch(
      /Not saved/,
    );
    expect(posts.map((x) => x.url)).toEqual(["/api/web-url"]);
    expect(await row.locator("[data-addr-now]").textContent()).toBe(before);
    await p.context().close();
  }, 60_000);

  it("every control is a named form element; the theme shows its swatches", async () => {
    if (!browser) return;
    const { p } = await open();
    const unnamed = (await controlNames(p)).filter(([, n]) => !n.trim());
    expect(unnamed).toEqual([]);
    expect(await p.$$("#set-body .swatches .sw")).toHaveLength(7);
    expect(
      await p
        .getByRole("group", { name: "Mode", exact: true })
        .getByRole("button")
        .count(),
    ).toBe(3);
    await p.context().close();
  }, 30_000);

  it("each entry point, clicked, shows its category with focus on the heading; the rail lands at the top", async () => {
    if (!browser) return;
    expect(await get("/local-dev?settings=1")).toEqual({
      status: 302,
      location: "/settings#editor",
    });
    const entries: [string, (p: Page) => Promise<void>, string | null][] = [
      [
        "the rail's Settings item",
        (p) => p.click('.den-rail [data-nav="settings"]'),
        null,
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
      await signIn(ctx, path.join(tmp, "home", ".den"), BASE);
      const p = await ctx.newPage();
      await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
      await p.goto(BASE + "/local-dev");
      await p.waitForSelector(".den-rail .den-ni");
      await p.waitForSelector("#ws-open-graph");
      await act(p);
      await p.waitForURL(/\/settings(\?|#|$)/, { timeout: 5000 });
      await p.waitForSelector("#set-body section");
      const landed = await p
        .waitForFunction(
          (c) => {
            const current = (id: string) =>
              document
                .querySelector(`#set-nav [data-cat="${id}"]`)
                ?.getAttribute("aria-current") === "true";
            if (c) return document.activeElement?.id === `h-${c}` && current(c);
            const bar = document.querySelector(".den-top")!;
            const q = document.getElementById("set-q")!;
            return (
              current("appearance") &&
              document.getElementById("den-content")!.scrollTop === 0 &&
              q.getBoundingClientRect().top >=
                bar.getBoundingClientRect().bottom &&
              !document.activeElement?.id?.startsWith("h-")
            );
          },
          cat,
          { timeout: 3000 },
        )
        .then(() => "ok")
        .catch(async () =>
          JSON.stringify(
            await p.evaluate(() => ({
              url: location.pathname + location.search + location.hash,
              scrollTop: document.getElementById("den-content")?.scrollTop,
              focus: document.activeElement?.id,
              current: document
                .querySelector('#set-nav [aria-current="true"]')
                ?.getAttribute("data-cat"),
            })),
          ),
        );
      expect({ name, landed }).toEqual({ name, landed: "ok" });
      expect(await p.locator(".ph h1").textContent()).toBe("Settings");
      await ctx.close();
    }
    const { p } = await open("/settings#editor");
    expect(
      await p.getAttribute('.den-rail [data-nav="settings"]', "aria-current"),
    ).toBe("page");
    await p.click(".appearance-btn");
    await p
      .locator(".den-pop")
      .getByRole("menuitem", { name: "All settings" })
      .click();
    await p.waitForFunction(
      () => document.activeElement?.id === "h-appearance",
      undefined,
      { timeout: 3000 },
    );
    await p.context().close();
  }, 90_000);
});

describe("the current category (SA's dev.20 run)", () => {
  it("#distribution, or a click on the last short section, marks it current after the scroll settles", async () => {
    if (!browser) return;
    const current = (p: Page) =>
      p.evaluate(
        () =>
          document
            .querySelector('#set-nav [aria-current="true"]')
            ?.getAttribute("data-cat") ?? null,
      );
    const settledOn = async (p: Page, id: string) => {
      await p
        .waitForFunction(
          (want) => {
            const w = window as unknown as { y?: number; still?: number };
            const y = document.getElementById("den-content")!.scrollTop;
            w.still = w.y === y ? (w.still ?? 0) + 1 : 0;
            w.y = y;
            const cur = document
              .querySelector('#set-nav [aria-current="true"]')
              ?.getAttribute("data-cat");
            return cur === want && w.still > 6;
          },
          id,
          { polling: 100, timeout: 8000 },
        )
        .catch(() => undefined);
      return { id, current: await current(p) };
    };
    const last = async (p: Page) => (await sectionIds(p)).at(-1)!;
    const { p } = await open("/settings#distribution");
    const end = await last(p);
    expect(await settledOn(p, end)).toEqual({ id: end, current: end });
    const ids = await sectionIds(p);
    for (const id of [ids.at(-2)!, ids.at(-1)!]) {
      await p.click(`#set-nav [data-cat="${id}"]`);
      expect(await settledOn(p, id)).toEqual({ id, current: id });
    }
    await p.context().close();
  }, 30_000);
});

describe("aria-current holds your pick while the page scrolls (SA's dev.21 run)", () => {
  it("a click or Enter on a category marks only it during the smooth scroll, then the spy resumes", async () => {
    if (!browser) return;
    const { p } = await open("/settings");
    const ids = await sectionIds(p);
    const watch = () =>
      p.evaluate(() => {
        const w = window as unknown as { marks: string[] };
        w.marks = [];
        const nav = document.getElementById("set-nav")!;
        new MutationObserver(() => {
          const cur = nav
            .querySelector('[aria-current="true"]')
            ?.getAttribute("data-cat");
          if (cur && w.marks.at(-1) !== cur) w.marks.push(cur);
        }).observe(nav, {
          subtree: true,
          attributes: true,
          attributeFilter: ["aria-current"],
        });
      });
    const marks = () =>
      p.evaluate(() => (window as unknown as { marks: string[] }).marks);
    const settled = () =>
      p.waitForFunction(
        () => {
          const w = window as unknown as { y?: number; still?: number };
          const y = document.getElementById("den-content")!.scrollTop;
          w.still = w.y === y ? (w.still ?? 0) + 1 : 0;
          w.y = y;
          return w.still > 6;
        },
        undefined,
        { polling: 100, timeout: 5000 },
      );
    const far = ids.at(-2)!;
    await watch();
    await p.click(`#set-nav [data-cat="${far}"]`);
    await settled();
    expect(await marks()).toEqual([far]);
    await watch();
    await p.focus(`#set-nav [data-cat="${ids[0]}"]`);
    await p.keyboard.press("Enter");
    await settled();
    expect(await marks()).toEqual([ids[0]]);
    await watch();
    await p.evaluate((id) => {
      document.getElementById(`cat-${id}`)!.scrollIntoView({ block: "start" });
    }, ids[2]);
    await settled();
    expect((await marks()).at(-1)).toBe(ids[2]);
    await p.context().close();
  }, 30_000);
});

describe("den#143: the page grows while it scrolls to your pick", () => {
  it("you still land on the category you picked, and only it is marked", async () => {
    if (!browser) return;
    const { p } = await open("/settings");
    const ids = await sectionIds(p);
    const far = ids.at(-2)!;
    await p.evaluate(() => {
      const w = window as unknown as { marks: string[] };
      w.marks = [];
      const nav = document.getElementById("set-nav")!;
      new MutationObserver(() => {
        const cur = nav
          .querySelector('[aria-current="true"]')
          ?.getAttribute("data-cat");
        if (cur && w.marks.at(-1) !== cur) w.marks.push(cur);
      }).observe(nav, {
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-current"],
      });
    });
    await p.click(`#set-nav [data-cat="${far}"]`);
    await p.waitForTimeout(80);
    await p.evaluate(() => {
      const grow = document.createElement("div");
      grow.style.height = "1600px";
      const body = document.getElementById("set-body")!;
      body.insertBefore(grow, body.firstChild);
    });
    await p.waitForFunction(
      () => {
        const w = window as unknown as { y?: number; still?: number };
        const y = document.getElementById("den-content")!.scrollTop;
        w.still = w.y === y ? (w.still ?? 0) + 1 : 0;
        w.y = y;
        return w.still > 15;
      },
      undefined,
      { polling: 100, timeout: 8000 },
    );
    expect(
      await p.evaluate(() => (window as unknown as { marks: string[] }).marks),
    ).toEqual([far]);
    const off = await p.evaluate((id) => {
      const sc = document.getElementById("den-content")!;
      const under =
        parseFloat(getComputedStyle(sc).getPropertyValue("--set-top")) || 0;
      const atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
      const top =
        document.getElementById(`cat-${id}`)!.getBoundingClientRect().top -
        sc.getBoundingClientRect().top -
        under;
      return atEnd && top > 0 && top < sc.clientHeight ? 0 : Math.abs(top);
    }, far);
    expect(off).toBeLessThan(40);
    await p.context().close();
  }, 30_000);
});

describe("R21a (Ward QA 2026-11-05): the search and the category list stay put", () => {
  it("scrolled to the foot, the search box and the categories are still in view, below the bar, and the search still clicks", async () => {
    if (!browser) return;
    const { p } = await open("/settings");
    const at = () =>
      p.evaluate(() => {
        const r = (id: string) =>
          document.getElementById(id)!.getBoundingClientRect();
        const box = r("den-content");
        return {
          scroll: document.getElementById("den-content")!.scrollTop,
          top: Math.round(box.top),
          q: Math.round(r("set-q").top),
          qBottom: Math.round(r("set-q").bottom),
          ph: Math.round(
            document.querySelector(".ph")!.getBoundingClientRect().bottom,
          ),
          nav: Math.round(r("set-nav").top),
          navBottom: Math.round(r("set-nav").bottom),
        };
      });
    const t0 = await at();
    await p.evaluate(() => {
      const c = document.getElementById("den-content")!;
      c.scrollTop = c.scrollHeight;
    });
    await p.waitForTimeout(300);
    const t1 = await at();
    expect(t1.scroll).toBeGreaterThan(300);
    expect(t1.q).toBeGreaterThanOrEqual(t1.top);
    expect(Math.abs(t1.q - t0.q)).toBeLessThanOrEqual(20);
    expect(t1.nav).toBeGreaterThanOrEqual(t1.ph);
    expect(t1.navBottom).toBeLessThanOrEqual(900);
    await p.click("#set-q");
    await p.keyboard.type("dock");
    await p.waitForFunction(
      () => !!document.querySelector('#set-body [data-setting="shell.dock"]'),
    );
    await p.context().close();
  }, 30_000);
});

describe("one h1 per page (the brand is not a heading)", () => {
  it("/settings and /services each have exactly one h1, the page's own, in main", async () => {
    if (!browser) return;
    for (const [url, title] of [
      ["/settings", "Settings"],
      ["/services", "Services"],
    ]) {
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      await signIn(ctx, path.join(tmp, "home", ".den"), BASE);
      const p = await ctx.newPage();
      await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
      await p.goto(BASE + url);
      await p.waitForSelector(".den-rail .den-ni");
      const h1s = await p.$$eval("h1", (hs) =>
        hs.map((h) => ({
          text: (h.textContent ?? "").trim(),
          inMain: !!h.closest("#den-content"),
        })),
      );
      expect({ url, h1s }).toEqual({
        url,
        h1s: [{ text: title, inMain: true }],
      });
      expect(await p.locator(".den-top .den-title").count()).toBe(1);
      await ctx.close();
    }
  }, 30_000);
});
