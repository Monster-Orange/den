import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import { denAuth } from "./helpers/den-auth.js";
import { signIn } from "./helpers/signed-in.js";
import { startDenServer, stopServer } from "../../child-servers.js";
import { pageImport } from "./helpers/page-import.js";
import { launchBrowser } from "../helpers/browser.js";
import { writeHostRefreshState } from "../../../src/sessions/host-refresh-state.js";
import { writeCheckState } from "../../../src/updates/update-check-state.js";

const ENGINE = process.cwd();
let PORT = 0;
let tmp: string;
let dist: string;
let server: ChildProcess | null = null;

function request(
  method: string,
  p: string,
  body?: unknown,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        host: "localhost",
        port: PORT,
        path: p,
        method,
        timeout: 10_000,
        headers: {
          ...(method === "GET" ? {} : denAuth(path.join(tmp, "home", ".den"))),
          ...(data
            ? {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(data),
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
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.end(data);
  });
}

const SERVER_TIMER_FILES = new Set([
  path.join("home", ".den", "host-refresh.json"),
  path.join("home", ".den", "server-agent", "update", "check.json"),
]);

function snapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.endsWith(".lock")) walk(abs);
      } else if (e.isFile() && !SERVER_TIMER_FILES.has(path.relative(tmp, abs)))
        out[path.relative(tmp, abs)] = createHash("sha256")
          .update(fs.readFileSync(abs))
          .digest("hex");
    }
  };
  walk(path.join(tmp, "dist"));
  walk(path.join(tmp, "home", ".den"));
  return out;
}

const USER_YML = path.join("dist", "config", "local", "user.yml");
const RECORD = path.join("home", ".den", "setting-changes.json");

function recordedSince(since: string): string[] {
  const all = JSON.parse(
    fs.readFileSync(path.join(tmp, RECORD), "utf-8"),
  ) as Record<string, { at: string }>;
  return Object.keys(all).filter((k) => all[k].at >= since);
}

beforeAll(async () => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-theme-iso-")),
  );
  dist = path.join(tmp, "dist");
  fs.mkdirSync(path.join(dist, "config", "local"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "home"));
  fs.writeFileSync(path.join(dist, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(dist, "config", "den.yml"),
    "brand:\n  theme: den\nedge:\n  org: acme\n  domain: acme.test\n  routes:\n    web: 7777\n",
  );
  fs.writeFileSync(
    path.join(dist, "config", "local", "user.yml"),
    yaml.stringify({
      editor: "vim",
      graph: { direction: "right" },
      edge: { aliases: ["mine.acme.test"] },
      server_log: { slow_request_ms: 600_000, event_loop_lag_ms: 600_000 },
    }),
  );
  fs.writeFileSync(
    path.join(dist, "config", "local", "workspaces.yml"),
    yaml.stringify({
      active: ["ws-a", "ws-b", "ws-c"],
      focus: "ws-a",
      workspaces: {
        "ws-a": { services: {} },
        "ws-b": { services: {} },
        "ws-c": { services: {} },
      },
    }),
  );
  fs.cpSync(
    path.join(ENGINE, "themes", "den"),
    path.join(dist, "plugins", "paper"),
    {
      recursive: true,
    },
  );
  const mf = path.join(dist, "plugins", "paper", "den-theme.json");
  fs.writeFileSync(
    mf,
    JSON.stringify({
      ...JSON.parse(fs.readFileSync(mf, "utf-8")),
      id: "paper",
      name: "Paper",
    }),
  );

  const fakeSudo = path.join(tmp, "bin", "sudo");
  fs.mkdirSync(path.dirname(fakeSudo), { recursive: true });
  fs.writeFileSync(fakeSudo, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const started = await startDenServer(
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
        DEN_NO_OPEN: "1",
        DEN_SYSTEM_SUDO: fakeSudo,
      },
    },
    { timeoutMs: 40_000 },
  );
  server = started.server;
  PORT = started.port;
  const refresh = path.join(tmp, "home", ".den", "host-refresh.json");
  const until = Date.now() + 30_000;
  while (Date.now() < until) {
    try {
      if (
        (JSON.parse(fs.readFileSync(refresh, "utf-8")) as { endedAt?: string })
          .endedAt
      )
        break;
    } catch {
      /* empty */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}, 90_000);

afterAll(async () => {
  await stopServer(server ?? undefined);
  server = null;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("switching theme or mode (criterion 5)", () => {
  it("changes nothing but the appearance block of the settings file", async () => {
    const info = JSON.parse(
      (await request("GET", "/api/server-info")).body,
    ) as {
      pid: number;
      startedAt: string;
    };
    const edgeBefore = (await request("GET", "/api/edge")).body;
    const daemonsBefore = (await request("GET", "/api/service/daemons")).body;
    const since = new Date().toISOString();
    const userBefore = yaml.parse(
      fs.readFileSync(path.join(tmp, USER_YML), "utf-8"),
    ) as Record<string, unknown>;
    await new Promise((r) => setTimeout(r, 500));
    const before = snapshot();

    for (const appearance of [
      { theme: "paper", mode: "light" },
      { mode: "dark" },
      { theme: "den", mode: "system" },
      { theme: "paper" },
    ]) {
      const r = await request("POST", "/api/settings", { appearance });
      expect([appearance, r.status]).toEqual([appearance, 200]);
    }
    expect((await request("GET", "/theme.css")).body).toMatch(
      /Paper .*\(paper,/,
    );
    const themes = JSON.parse((await request("GET", "/api/themes")).body) as {
      active: { id: string };
      prefs: { theme: string; mode: string };
    };
    expect(themes.active.id).toBe("paper");
    expect(themes.prefs).toEqual({ theme: "paper", mode: "system" });
    await request("POST", "/api/settings", { appearance: { mode: "light" } });
    const page = (await request("GET", "/services")).body;
    expect(page).toContain('var m = "light"');
    expect(page).toContain('"dark";');
    expect(page).not.toMatch(/@@DEN_/);
    await request("POST", "/api/settings", { appearance: { mode: "system" } });

    await new Promise((r) => setTimeout(r, 500));
    const after = snapshot();
    const changed = Object.keys({ ...before, ...after }).filter(
      (f) => before[f] !== after[f],
    );
    expect(changed).toEqual([USER_YML, RECORD]);
    expect(
      recordedSince(since).filter((k) => !k.startsWith("appearance.")),
    ).toEqual([]);

    const userAfter = yaml.parse(
      fs.readFileSync(path.join(tmp, USER_YML), "utf-8"),
    ) as Record<string, unknown>;
    const { appearance, ...rest } = userAfter;
    expect(appearance).toEqual({ theme: "paper" });
    expect(rest).toEqual(userBefore);

    expect((await request("GET", "/api/edge")).body).toBe(edgeBefore);
    expect((await request("GET", "/api/service/daemons")).body).toBe(
      daemonsBefore,
    );
    const infoAfter = JSON.parse(
      (await request("GET", "/api/server-info")).body,
    ) as typeof info;
    expect(infoAfter.pid).toBe(info.pid);
    expect(infoAfter.startedAt).toBe(info.startedAt);
  }, 30_000);

  it("Org default stores null; the org's theme by name is pinned", async () => {
    const settings = async () =>
      (
        JSON.parse((await request("GET", "/api/settings")).body) as {
          appearance: { theme: string | null };
        }
      ).appearance.theme;
    const themes = async () =>
      JSON.parse((await request("GET", "/api/themes")).body) as {
        org_default: { id: string; name: string };
        active: { id: string; chosen_by: string };
      };
    const stored = () =>
      (
        yaml.parse(fs.readFileSync(path.join(tmp, USER_YML), "utf-8")) as {
          appearance?: { theme?: string };
        }
      ).appearance?.theme;
    expect((await themes()).org_default).toEqual({ id: "den", name: "Den" });
    for (const [theme, kept, chosenBy] of [
      [null, null, "distribution"],
      ["den", "den", "user"],
    ] as const) {
      expect(
        (
          await request("POST", "/api/settings", {
            appearance: { theme: "paper" },
          })
        ).status,
      ).toBe(200);
      expect(await settings()).toBe("paper");
      expect(
        (await request("POST", "/api/settings", { appearance: { theme } }))
          .status,
      ).toBe(200);
      expect(await settings()).toBe(kept);
      expect((await themes()).active).toEqual(
        expect.objectContaining({ id: "den", chosen_by: chosenBy }),
      );
      expect(stored()).toBe(kept ?? undefined);
    }
    await request("POST", "/api/settings", { appearance: { theme: null } });
  });

  it("a timer write of the server's own state between snapshots isn't a change", async () => {
    const before = snapshot();
    const stateDir = path.join(tmp, "home", ".den");
    writeHostRefreshState(stateDir, {
      state: "waiting",
      startedAt: new Date().toISOString(),
      waitSeconds: 30,
      pid: process.pid,
      by: "start",
    });
    writeCheckState(stateDir, { everyMinutes: 60, next: null });
    const r = await request("POST", "/api/settings", {
      appearance: { theme: "nope" },
    });
    expect(r.status).toBe(400);
    expect(snapshot()).toEqual(before);
  });

  it("refuses a theme that is not installed, writing nothing", async () => {
    const before = snapshot();
    const r = await request("POST", "/api/settings", {
      appearance: { theme: "nope" },
    });
    expect(r.status).toBe(400);
    expect(snapshot()).toEqual(before);
  });
});

describe("switching the view scope", () => {
  it("changes nothing but the view block of the settings file", async () => {
    const info = JSON.parse(
      (await request("GET", "/api/server-info")).body,
    ) as { pid: number; startedAt: string };
    const edgeBefore = (await request("GET", "/api/edge")).body;
    const daemonsBefore = (await request("GET", "/api/service/daemons")).body;
    const workspaces = async () => {
      const w = JSON.parse((await request("GET", "/api/workspaces")).body) as {
        active: string[];
        focus: string;
        workspaces: unknown;
      };
      return [w.active, w.focus, w.workspaces];
    };
    const wsBefore = await workspaces();
    const since = new Date().toISOString();
    const userBefore = yaml.parse(
      fs.readFileSync(path.join(tmp, USER_YML), "utf-8"),
    ) as Record<string, unknown>;
    await new Promise((r) => setTimeout(r, 500));
    const before = snapshot();

    for (const scope of ["ws-b", "all", "ws-c", "ws-a", "ws-b"]) {
      const r = await request("POST", "/api/scope", { scope });
      expect([scope, r.status]).toEqual([scope, 200]);
      const view = JSON.parse((await request("GET", "/api/scope")).body) as {
        scope: string;
        focus: string;
      };
      expect([scope, view.scope, view.focus]).toEqual([scope, scope, "ws-a"]);
      expect((await request("GET", "/api/health")).status).toBe(200);
      expect((await request("GET", "/api/services")).status).toBe(200);
    }

    await new Promise((r) => setTimeout(r, 500));
    const after = snapshot();
    const changed = Object.keys({ ...before, ...after }).filter(
      (f) => before[f] !== after[f],
    );
    expect(changed).toEqual([USER_YML, RECORD]);
    expect(recordedSince(since).filter((k) => !k.startsWith("view."))).toEqual(
      [],
    );
    const { view, ...rest } = yaml.parse(
      fs.readFileSync(path.join(tmp, USER_YML), "utf-8"),
    ) as Record<string, unknown>;
    expect(view).toEqual({ scope: "ws-b" });
    expect(rest).toEqual(userBefore);

    expect((await request("GET", "/api/edge")).body).toBe(edgeBefore);
    expect((await request("GET", "/api/service/daemons")).body).toBe(
      daemonsBefore,
    );
    expect(await workspaces()).toEqual(wsBefore);
    const infoAfter = JSON.parse(
      (await request("GET", "/api/server-info")).body,
    ) as typeof info;
    expect([infoAfter.pid, infoAfter.startedAt]).toEqual([
      info.pid,
      info.startedAt,
    ]);
    await request("POST", "/api/scope", { scope: "all" });
  }, 30_000);
});

describe("pinning, collapsing, hiding and reordering the rail (R14, R21)", () => {
  it("changes nothing but the shell block of the settings file", async () => {
    const info = JSON.parse(
      (await request("GET", "/api/server-info")).body,
    ) as { pid: number; startedAt: string };
    const edgeBefore = (await request("GET", "/api/edge")).body;
    const daemonsBefore = (await request("GET", "/api/service/daemons")).body;
    const since = new Date().toISOString();
    const userBefore = yaml.parse(
      fs.readFileSync(path.join(tmp, USER_YML), "utf-8"),
    ) as Record<string, unknown>;
    await new Promise((r) => setTimeout(r, 500));
    const before = snapshot();

    for (const shell of [
      { pins: [{ item: "shop", project: null }] },
      {
        pins: [
          { item: "shop", project: null },
          { item: "billing/api", project: null },
        ],
      },
      { collapsed: true },
      { pins: [{ item: "billing/api", project: null }], collapsed: false },
      { hidden: ["tests", "release"] },
      { order: ["logs", "services", "local-dev"] },
      { projectColours: { shop: "teal", ledger: "gold" } },
      { projectColours: { ledger: null } },
      { hidden: ["tests"] },
    ]) {
      const r = await request("POST", "/api/settings", { shell });
      expect([shell, r.status]).toEqual([shell, 200]);
    }
    const got = JSON.parse((await request("GET", "/api/settings")).body) as {
      shell: unknown;
    };
    expect(got.shell).toEqual({
      pins: [{ item: "billing/api", project: null }],
      collapsed: false,
      hidden: ["tests"],
      order: ["logs", "services", "local-dev"],
      dock: false,
      dockHeight: 0,
      projectOrder: [],
      folded: [],
      projectColours: { shop: "teal" },
    });
    const ws = JSON.parse((await request("GET", "/api/workspaces")).body) as {
      projectColours?: unknown;
    };
    expect(ws.projectColours).toEqual({ shop: "teal" });
    for (const shell of [
      { pins: ["../etc"] },
      { hidden: ["../etc"] },
      { order: "logs" },
      { projectColours: { shop: "red" } },
    ]) {
      const bad = await request("POST", "/api/settings", { shell });
      expect([shell, bad.status]).toEqual([shell, 400]);
    }

    await new Promise((r) => setTimeout(r, 500));
    const after = snapshot();
    const changed = Object.keys({ ...before, ...after }).filter(
      (f) => before[f] !== after[f],
    );
    expect(changed).toEqual([USER_YML, RECORD]);
    expect(recordedSince(since).filter((k) => !k.startsWith("shell."))).toEqual(
      [],
    );
    const { shell, ...rest } = yaml.parse(
      fs.readFileSync(path.join(tmp, USER_YML), "utf-8"),
    ) as Record<string, unknown>;
    expect(shell).toEqual({
      pins: [{ item: "billing/api" }],
      hidden: ["tests"],
      order: ["logs", "services", "local-dev"],
      projectColours: { shop: "teal" },
    });
    expect(rest).toEqual(userBefore);

    expect((await request("GET", "/api/edge")).body).toBe(edgeBefore);
    expect((await request("GET", "/api/service/daemons")).body).toBe(
      daemonsBefore,
    );
    const infoAfter = JSON.parse(
      (await request("GET", "/api/server-info")).body,
    ) as typeof info;
    expect([infoAfter.pid, infoAfter.startedAt]).toEqual([
      info.pid,
      info.startedAt,
    ]);
    await request("POST", "/api/settings", {
      shell: { pins: [], hidden: [], order: [] },
    });
  }, 30_000);
});

describe("the top bar's overlays (0.3.0-dev.20: R6, R8, R10, R15, R17)", () => {
  it("opening the palette, drawer, lock and user menu, and switching appearance and theme from the palette, writes only appearance", async () => {
    let browser: import("playwright").Browser;
    try {
      const { chromium } = await import("playwright");
      browser = await launchBrowser(chromium);
    } catch (err) {
      if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
      throw err;
    }
    try {
      const info = JSON.parse(
        (await request("GET", "/api/server-info")).body,
      ) as { pid: number; startedAt: string };
      const edgeBefore = (await request("GET", "/api/edge")).body;
      const daemonsBefore = (await request("GET", "/api/service/daemons")).body;
      await request("POST", "/api/settings", {
        appearance: { theme: null, mode: "system" },
      });
      const since = new Date().toISOString();
      const userBefore = yaml.parse(
        fs.readFileSync(path.join(tmp, USER_YML), "utf-8"),
      ) as Record<string, unknown>;
      await new Promise((r) => setTimeout(r, 500));

      const latest = (
        JSON.parse((await request("GET", "/api/changelog")).body) as {
          version: string;
        }[]
      )[0]?.version;
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 800 },
      });
      await ctx.addInitScript((v) => {
        try {
          localStorage.setItem("den-changelog-seen", v);
        } catch {
          /* empty */
        }
      }, latest ?? "");
      await signIn(
        ctx,
        path.join(tmp, "home", ".den"),
        `http://localhost:${PORT}`,
      );
      const before = snapshot();
      const p = await ctx.newPage();
      const reqs: string[] = [];
      p.on("request", (r) =>
        reqs.push(
          `${r.method()} ${new URL(r.url()).pathname} ${r.postData() ?? ""}`.trim(),
        ),
      );
      await p.goto(`http://localhost:${PORT}/services`);
      await p.waitForSelector(".den-rail .den-ni");
      await p.waitForFunction(
        () =>
          document.getElementById("den-status")?.getAttribute("aria-busy") ===
          "false",
      );
      await p.click("#den-status");
      await p.waitForSelector(".den-drawer");
      await p.keyboard.press("Escape");
      await p.evaluate(
        `${pageImport("/page-frame/ui/topbar.js")}.then((m) => void m.askSudo({ command: "sudo true" }))`,
      );
      await p.waitForSelector("#den-lock-pop");
      await p.keyboard.press("Escape");
      await p.click("#appearance-btn");
      await p.waitForSelector(".den-pop");
      await p.keyboard.press("Escape");
      await p.click("#den-search");
      await p.waitForSelector(".den-pal");
      await p.keyboard.press("Escape");
      await p.keyboard.press("Control+k");
      await p.keyboard.type("appearance light");
      await p.keyboard.press("Enter");
      await p.waitForFunction(
        () => document.documentElement.dataset.mode === "light",
      );
      await p.keyboard.press("Control+k");
      await p.keyboard.type("theme paper");
      await p.keyboard.press("Enter");
      await p.waitForFunction(() =>
        [...document.querySelectorAll("link")].some((l) =>
          /\/theme\.css\?t=/.test(l.getAttribute("href") ?? ""),
        ),
      );
      await p.waitForTimeout(300);
      await ctx.close();

      expect(reqs.filter((r) => !r.startsWith("GET "))).toEqual([
        'POST /api/settings {"appearance":{"mode":"light"}}',
        'POST /api/settings {"appearance":{"theme":"paper"}}',
      ]);
      expect(
        reqs.filter(
          (r) =>
            r !== "GET /api/edge/address" &&
            /\/api\/(service\/(exec|start|stop|restart)|workspace\/|workspaces\/|edge\/|web\/restart|run\b|release\/)/.test(
              r,
            ),
        ),
      ).toEqual([]);

      await new Promise((r) => setTimeout(r, 500));
      const after = snapshot();
      const changed = Object.keys({ ...before, ...after }).filter(
        (f) => before[f] !== after[f],
      );
      expect(changed).toEqual([USER_YML, RECORD]);
      expect(
        recordedSince(since).filter((k) => !k.startsWith("appearance.")),
      ).toEqual([]);
      const { appearance, ...rest } = yaml.parse(
        fs.readFileSync(path.join(tmp, USER_YML), "utf-8"),
      ) as Record<string, unknown>;
      expect(appearance).toEqual({ theme: "paper", mode: "light" });
      const { appearance: _was, ...restBefore } = userBefore;
      void _was;
      expect(rest).toEqual(restBefore);
      expect((await request("GET", "/api/edge")).body).toBe(edgeBefore);
      expect((await request("GET", "/api/service/daemons")).body).toBe(
        daemonsBefore,
      );
      const infoAfter = JSON.parse(
        (await request("GET", "/api/server-info")).body,
      ) as typeof info;
      expect([infoAfter.pid, infoAfter.startedAt]).toEqual([
        info.pid,
        info.startedAt,
      ]);
    } finally {
      await browser.close();
      await request("POST", "/api/settings", {
        appearance: { theme: null, mode: "system" },
      });
    }
  }, 60_000);
});
