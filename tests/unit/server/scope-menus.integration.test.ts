import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { enCatalog } from "./helpers/en-catalog.js";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { startDenServer, stopServer } from "../../child-servers.js";
import { signIn, signedIn, type SignedIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp = "";
let root = "";
let port = 0;
let server: ChildProcess;
let browser: Browser | null = null;

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const base = () => `http://127.0.0.1:${port}`;
const stateDir = () => path.join(tmp, "home");
let session: SignedIn | null = null;
async function pageHeaders(): Promise<Record<string, string>> {
  session ??= await signedIn(stateDir(), base());
  return session.headers;
}
async function post(p: string, body: unknown): Promise<void> {
  const r = await request("POST", p, body, await pageHeaders());
  if (r.status >= 300) throw new Error(`POST ${p}: ${r.status}`);
}
function request(
  method: string,
  p: string,
  body?: unknown,
  extra: Record<string, string> = {},
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: p,
        method,
        timeout: 15_000,
        agent: false,
        headers: {
          ...extra,
          ...(data
            ? {
                "Content-Type": "application/json",
                "Content-Length": String(Buffer.byteLength(data)),
              }
            : {}),
        },
      },
      (res) => {
        let out = "";
        res.on("data", (c: Buffer) => (out += c.toString()));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, body: out }),
        );
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`timeout: ${p}`)));
    req.end(data);
  });
}
const getJson = async <T>(p: string): Promise<T> =>
  JSON.parse((await request("GET", p)).body) as T;
const wsFile = () =>
  fs.readFileSync(
    path.join(root, "config", "local", "workspaces.yml"),
    "utf-8",
  );

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-r4-")));
  root = path.join(tmp, "dist");
  const repos = path.join(tmp, "repos");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "github_org: acme",
      "org:",
      "  id: acme",
      "orgs:",
      "  acme:",
      "    label: Acme Labs",
      "",
    ].join("\n"),
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    ["shop", "billing", "search"]
      .map((n) => `${n}:\n  gh: acme/${n}\n`)
      .join(""),
  );
  const entry = (n: string): string[] => [
    `      ${n}:`,
    "        mode: dev-managed",
    `        path: ${path.join(repos, n)}`,
  ];
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [ws-a, ws-b, ws-c]",
      "focus: ws-a",
      "workspaces:",
      "  ws-a:",
      "    services:",
      ...entry("shop"),
      ...entry("billing"),
      ...entry("search"),
      "  ws-b:",
      "    services:",
      ...entry("shop"),
      ...entry("billing"),
      "  ws-c:",
      "    services:",
      ...entry("search"),
      "",
    ].join("\n"),
  );
  for (const n of ["shop", "billing", "search"])
    write(
      path.join(repos, n, ".den.yml"),
      `name: ${n}\nservices:\n  api:\n    commands:\n      local:\n        up: "true"\n`,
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
        DEN_HOME: path.join(tmp, "home"),
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
  );
  server = started.server;
  port = started.port;
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") throw err;
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function selectionLandsOnThePick(p: Page): Promise<void> {
  await p.addInitScript(() => {
    let fn: ((...a: unknown[]) => unknown) | undefined;
    let held: unknown[] | null = null;
    let released = false;
    document.addEventListener(
      "click",
      (e) => {
        if (released) return;
        if (!(e.target as Element)?.closest?.(".den-pop .den-mi")) return;
        released = true;
        if (held && fn) fn(...held);
      },
      true,
    );
    Object.defineProperty(window, "selectWorkspace", {
      configurable: true,
      get: () =>
        fn &&
        ((...a: unknown[]) => {
          if (released) return fn!(...a);
          held = a;
          return Promise.resolve();
        }),
      set: (v: (...a: unknown[]) => unknown) => {
        fn = v;
      },
    });
  });
}

async function open(
  url: string,
  size = { width: 1440, height: 800 },
  before?: (p: Page) => Promise<void>,
): Promise<{ p: Page; writes: string[] }> {
  const ctx = await browser!.newContext({ viewport: size });
  await signIn(ctx, stateDir(), base());
  const latest = (await getJson<{ version: string }[]>("/api/changelog"))[0]
    ?.version;
  await ctx.addInitScript((v) => {
    try {
      localStorage.setItem("den-changelog-seen", v);
    } catch {
      /* empty */
    }
  }, latest ?? "");
  const p = await ctx.newPage();
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET")
      writes.push(
        `${r.method()} ${new URL(r.url()).pathname} ${r.postData() ?? ""}`,
      );
  });
  await before?.(p);
  await p.goto(`http://127.0.0.1:${port}${url}`);
  await p.waitForSelector(".den-rail .den-ni");
  await p.evaluate(() =>
    (window as unknown as { closeChangelog?: () => void }).closeChangelog?.(),
  );
  return { p, writes };
}

describe("the org label", () => {
  it("is the GitHub org's orgs: label, with where it came from (additive)", async () => {
    const cfg = await getJson<{ org: unknown }>("/api/den/config");
    expect(cfg.org).toEqual({
      id: "acme",
      title: "Acme Labs",
      title_source: "orgs",
    });
    if (!browser) return;
    const { p } = await open("/services");
    await p.waitForFunction(
      () => !document.getElementById("org-crumb")?.hidden,
    );
    expect(await p.textContent("#org-crumb")).toBe("Company Acme Labs");
    await p.context().close();
  }, 30_000);
});

describe("Workspace ▾ (R4)", () => {
  it("picking a workspace sets the view and makes it the CLI default; All active sets only the view", async () => {
    if (!browser) return;
    const { p, writes } = await open("/services");
    await p.waitForSelector("#ws-pill:not([hidden])");
    expect(await p.textContent("#ws-pill")).toBe("Project All active ▾");
    await p.click("#ws-pill");
    expect(
      await p.$$eval(".den-pop .den-mi", (r) =>
        r.map((x) => [x.textContent, x.getAttribute("aria-checked")]),
      ),
    ).toEqual([
      ["All active (3)", "true"],
      [`ws-a ${enCatalog()["ws.defaultTag"]}`, "false"],
      ["ws-b", "false"],
      ["ws-c", "false"],
      ["Manage projects…", null],
    ]);
    expect(
      await p.getAttribute('.den-pop .den-mi:has-text("ws-b")', "title"),
    ).toContain(enCatalog()["ws.pickTip"].split("__DEN_CLI__")[0]);
    await Promise.all([
      p.waitForNavigation(),
      p.click('.den-pop .den-mi:has-text("ws-b")'),
    ]);
    expect(writes).toEqual([
      'POST /api/workspaces {"name":"ws-b","action":"focus"}',
      'POST /api/scope {"scope":"ws-b"}',
    ]);
    expect(await getJson("/api/scope")).toMatchObject({
      scope: "ws-b",
      inView: ["ws-b"],
      focus: "ws-b",
    });
    await p.waitForSelector("#ws-pill:not([hidden])");
    const pill = p.locator("#ws-pill");
    expect(await pill.getByText("ws-b", { exact: true }).count()).toBe(1);
    expect(await pill.locator("[data-crumb-tag]").count()).toBe(1);
    await p.waitForSelector('[data-pin-toggle="billing"]');
    expect(await p.$$('[data-pin-toggle="search"]')).toHaveLength(0);

    writes.length = 0;
    const before = wsFile();
    await p.click("#ws-pill");
    await Promise.all([
      p.waitForNavigation(),
      p.click('.den-pop .den-mi:has-text("All active")'),
    ]);
    expect(writes).toEqual(['POST /api/scope {"scope":"all"}']);
    expect(wsFile()).toBe(before);
    expect((await getJson<{ focus: string }>("/api/workspaces")).focus).toBe(
      "ws-b",
    );
    await p.context().close();
    await post("/api/workspaces", { name: "ws-a", action: "focus" });
    await post("/api/scope", { scope: "all" });
  }, 60_000);
  it("re-picking the workspace in view makes it the CLI default when it isn't (the view stays)", async () => {
    if (!browser) return;
    await post("/api/scope", { scope: "ws-b" });
    await post("/api/workspaces", { name: "ws-a", action: "focus" });
    const { p, writes } = await open("/services");
    await p.waitForSelector("#ws-pill:not([hidden])");
    expect(await p.textContent("#ws-pill")).toBe("Project ws-b ▾");
    await p.click("#ws-pill");
    await Promise.all([
      p.waitForNavigation(),
      p.click('.den-pop .den-mi:has-text("ws-b")'),
    ]);
    expect(writes).toEqual([
      'POST /api/workspaces {"name":"ws-b","action":"focus"}',
    ]);
    expect(await getJson("/api/scope")).toMatchObject({
      scope: "ws-b",
      focus: "ws-b",
    });
    writes.length = 0;
    await p.waitForSelector("#ws-pill:not([hidden])");
    await p.click("#ws-pill");
    await p.click('.den-pop .den-mi:has-text("ws-b")');
    await p.waitForTimeout(300);
    expect(writes).toEqual([]);
    await p.context().close();
    await post("/api/workspaces", { name: "ws-a", action: "focus" });
    await post("/api/scope", { scope: "all" });
  }, 60_000);

  it("a page whose URL already names the workspace doesn't rewrite its URL once it loads", async () => {
    if (!browser) return;
    for (const q of ["ws=ws-a", "project=ws-a"]) {
      const { p } = await open(`/local-dev?${q}`);
      await p.context().addInitScript(() => {
        const w = window as unknown as { __rewrites: number };
        w.__rewrites = 0;
        const real = history.replaceState.bind(history);
        history.replaceState = (...a: Parameters<History["replaceState"]>) => {
          w.__rewrites++;
          return real(...a);
        };
      });
      await p.reload();
      await p.waitForSelector('.ws-item.active[data-name="ws-a"]');
      expect(
        await p.evaluate(
          () => (window as unknown as { __rewrites: number }).__rewrites,
        ),
      ).toBe(0);
      expect(new URL(p.url()).search).toBe(`?${q}`);
      await p.context().close();
    }
  }, 60_000);

  it("a page whose URL names a workspace (?ws=) follows the pick, so Workspaces never disagrees with the top bar", async () => {
    if (!browser) return;
    const { p } = await open(
      "/local-dev?ws=ws-a",
      undefined,
      selectionLandsOnThePick,
    );
    await p.waitForSelector("#ws-pill:not([hidden])");
    await p.click("#ws-pill");
    await Promise.all([
      p.waitForURL((u) => u.searchParams.get("project") === "ws-b"),
      p.click('.den-pop .den-mi:has-text("ws-b")'),
    ]);
    expect(new URL(p.url()).searchParams.get("project")).toBe("ws-b");
    await p.waitForSelector("#ws-pill:not([hidden])");
    await p.click("#ws-pill");
    await Promise.all([
      p.waitForURL(
        (u) => !u.searchParams.has("ws") && !u.searchParams.has("project"),
      ),
      p.click('.den-pop .den-mi:has-text("All active")'),
    ]);
    expect(new URL(p.url()).searchParams.has("ws")).toBe(false);
    await p.context().close();
    await post("/api/workspaces", { name: "ws-a", action: "focus" });
    await post("/api/scope", { scope: "all" });
  }, 60_000);

  it("re-picking the workspace in view on a ?ws= page follows the pick too (the reload shows ?ws=<pick>)", async () => {
    if (!browser) return;
    await post("/api/scope", { scope: "ws-b" });
    await post("/api/workspaces", { name: "ws-a", action: "focus" });
    const { p, writes } = await open("/local-dev?ws=ws-a");
    await p.waitForSelector("#ws-pill:not([hidden])");
    await p.waitForSelector('.ws-item.active[data-name="ws-a"]');
    await p.click("#ws-pill");
    await Promise.all([
      p.waitForURL((u) => u.searchParams.get("project") === "ws-b"),
      p.click('.den-pop .den-mi:has-text("ws-b")'),
    ]);
    expect(writes).toEqual([
      'POST /api/workspaces {"name":"ws-b","action":"focus"}',
    ]);
    expect(new URL(p.url()).searchParams.get("project")).toBe("ws-b");
    await p.context().close();
    await post("/api/workspaces", { name: "ws-a", action: "focus" });
    await post("/api/scope", { scope: "all" });
  }, 60_000);
});

describe("pins (a consumer's dev.17 run)", () => {
  it("a Services card's ☆ follows an unpin from the rail, without a reload", async () => {
    if (!browser) return;
    const { p } = await open("/services");
    const star = '.services-pane [data-pin-toggle="shop"]';
    await p.waitForSelector(star);
    await p.click(star);
    expect(await p.getAttribute(star, "aria-pressed")).toBe("true");
    await p.waitForSelector('.den-rail [data-pin="shop"]');
    await p.focus('.den-rail [data-pin="shop"]');
    await p.keyboard.press("Delete");
    expect(await p.getAttribute(star, "aria-pressed")).toBe("false");
    expect(await p.getAttribute(star, "aria-label")).toBe("Pin shop");
    await p.context().close();
  }, 30_000);
});

describe("one main landmark (a consumer's dev.17 run)", () => {
  it.each([
    "/local-dev",
    "/services",
    "/logs",
    "/verify",
    "/test-runs",
    "/environments",
    "/release",
  ])(
    "%s has exactly one, #den-content",
    async (url) => {
      if (!browser) return;
      const { p } = await open(url);
      expect(
        await p.$$eval("main, [role=main]", (m) => m.map((e) => e.id)),
      ).toEqual(["den-content"]);
      await p.context().close();
    },
    30_000,
  );
});

describe("the Graph page (a consumer's dev.17 run, on Local Dev until dev.35)", () => {
  it("the runs dock (its output) never covers a graph card", async () => {
    if (!browser) return;
    const { p } = await open("/graph", { width: 1440, height: 640 });
    await p.waitForSelector(".dg-card");
    await p.waitForTimeout(500);
    await p.evaluate(() =>
      (
        window as unknown as {
          denShell: { runs: { start: (id: string, l: string) => void } };
        }
      ).denShell.runs.start("shop", "up shop"),
    );
    await p.waitForTimeout(500);
    const hits = await p.$$eval(".dg-card", (cards) =>
      cards.map((c) => {
        const r = c.getBoundingClientRect();
        const hit = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        return hit?.closest("#den-dock")
          ? "runs dock"
          : hit?.closest(".dg-card") === c
            ? "card"
            : (hit?.className ?? "nothing");
      }),
    );
    expect(hits.length).toBeGreaterThan(0);
    expect(hits).toEqual(hits.map(() => "card"));
    await p.context().close();
  }, 30_000);
});
