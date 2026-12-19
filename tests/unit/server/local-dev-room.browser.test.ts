import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

const auth = () => denAuth(path.join(tmp, "home", ".den"));

const ENGINE = path.resolve(__dirname, "../../..");
const REPOS = ["shop", "billing", "search"];
const BIG = Array.from({ length: 10 }, (_, i) => `svc${i + 1}`);
let tmp = "";
let port = 0;
let server: ChildProcess;
let browser: Browser | null = null;
let latest = "";

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
const api = (p: string) => `http://localhost:${port}${p}`;

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-room-")));
  const root = path.join(tmp, "dist");
  const repos = path.join(tmp, "repos");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    "environments: [local]\ngithub_org: acme\nfeatures:\n  verify: true\n  releases: true\n",
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    [...REPOS, ...BIG].map((n) => `${n}:\n  gh: acme/${n}\n`).join(""),
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [main, big]",
      "focus: main",
      "workspaces:",
      "  main:",
      "    services:",
      ...REPOS.flatMap((n) => [
        `      ${n}:`,
        "        mode: dev-managed",
        `        path: ${path.join(repos, n)}`,
      ]),
      "  big:",
      "    services:",
      ...BIG.flatMap((n) => [
        `      ${n}:`,
        "        mode: dev-managed",
        `        path: ${path.join(repos, n)}`,
      ]),
      "",
    ].join("\n"),
  );
  for (const n of [...REPOS, ...BIG])
    write(
      path.join(repos, n, ".den.yml"),
      `name: ${n}\nservices:\n` +
        ["api", "worker"]
          .map(
            (s) => `  ${s}:\n    commands:\n      local:\n        up: "true"\n`,
          )
          .join(""),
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
        DEN_EDGE_DIR: path.join(tmp, "edge-state"),
        DEN_HOME: path.join(tmp, "home", ".den"),
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
  );
  server = started.server;
  port = started.port;
  latest =
    (
      (await (await fetch(api("/api/changelog"))).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server],
    after: () => fs.rmSync(tmp, { recursive: true, force: true }),
  });
});

const settled = (p: Page) =>
  until("the page to stop moving", () =>
    p.evaluate(
      () =>
        new Promise<boolean>((done) => {
          const snap = () => {
            const r = (s: string) => {
              const e = document.querySelector(s);
              if (!e) return null;
              const b = e.getBoundingClientRect();
              return [b.left, b.top, b.width, b.height].map(Math.round);
            };
            return JSON.stringify([
              document.querySelectorAll(".dg-card, .dg-grp").length,
              (document.querySelector(".dg-world") as HTMLElement | null)?.style
                .cssText,
              document.querySelector('[data-z="100"]')?.textContent,
              r(".dg-vp"),
              r(".sidebar"),
              r("#den-content > .ph"),
            ]);
          };
          let last = snap();
          let same = 0;
          const tick = () => {
            const now = snap();
            same = now === last ? same + 1 : 0;
            last = now;
            if (same >= 10) done(true);
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    ),
  );

async function open(
  o: {
    keep?: boolean;
    ws?: string;
    width?: number;
    height?: number;
    path?: "/graph" | "/";
  } = {},
): Promise<Page> {
  if (!o.keep)
    await fetch(api("/api/settings"), {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ graph: { workspaces: "open" } }),
    });
  const ctx = await browser!.newContext({
    viewport: { width: o.width ?? 1280, height: o.height ?? 800 },
  });
  await signIn(ctx, path.join(tmp, "home", ".den"), `http://localhost:${port}`);
  await ctx.addInitScript((v) => {
    try {
      localStorage.setItem("den-changelog-seen", v);
    } catch {
      /* empty */
    }
  }, latest);
  const p = await ctx.newPage();
  let pending = 0;
  let answered = () => {};
  const read = new Promise<void>((r) => (answered = r));
  const isRead = (u: string, m: string) =>
    m === "GET" && new URL(u).pathname === "/api/settings";
  p.on("request", (r) => {
    if (isRead(r.url(), r.method())) pending++;
  });
  const done = (r: { url(): string; method(): string }) => {
    if (isRead(r.url(), r.method()) && --pending === 0) answered();
  };
  p.on("requestfinished", done);
  p.on("requestfailed", done);
  const where = o.path ?? "/graph";
  await p.goto(api(`${where}?ws=${o.ws ?? "main"}`));
  await p.waitForSelector(where === "/" ? "#repo-table tr.repo" : ".dg-card");
  await read;
  await settled(p);
  return p;
}

const visible = async (p: Page, sel: string) =>
  (await p.$(sel))
    ? p.$eval(sel, (e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
    : false;
const vpArea = (p: Page) =>
  p.$eval(".dg-vp", (e) => {
    const r = e.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  });
const zoom = async (p: Page) =>
  parseInt((await p.textContent('[data-z="100"]'))!, 10);
async function fit(p: Page): Promise<number> {
  await p.click('[data-z="fit"]');
  await settled(p);
  return zoom(p);
}

describe("room for the graph (R23, Ward QA 2026-11-05; on /graph since dev.35)", () => {
  it("Maximize hides the page header; the graph grows and Fit zooms higher; Esc restores", async () => {
    if (!browser) return;
    const p = await open();
    expect(await p.$("#den-dock-out")).toBeNull();
    const before = await vpArea(p);
    const z0 = await fit(p);
    expect(z0).toBeGreaterThan(35);
    expect(z0).toBeLessThan(100);
    const PH = "#den-content > .ph";
    expect(await visible(p, PH)).toBe(true);

    await p.click('[data-z="max"]');
    await settled(p);
    expect(await p.getAttribute('[data-z="max"]', "aria-pressed")).toBe("true");
    expect(await visible(p, PH)).toBe(false);
    const max = await vpArea(p);
    expect(max.w).toBeGreaterThan(before.w + 20);
    expect(max.h).toBeGreaterThan(before.h + 60);
    const z1 = await fit(p);
    expect(z1).toBeGreaterThan(z0);

    await p.focus(".dg-vp");
    await p.keyboard.press("Escape");
    await settled(p);
    expect(await visible(p, PH)).toBe(true);
    expect(await p.getAttribute('[data-z="max"]', "aria-pressed")).toBe(
      "false",
    );
    expect(await vpArea(p)).toEqual(before);
    await p.context().close();
  }, 45_000);

  it("F maximizes with focus outside a field, and types an F in one", async () => {
    if (!browser) return;
    const p = await open();
    await p.click("[data-find]");
    await p.keyboard.press("F");
    const PH = "#den-content > .ph";
    expect(await p.inputValue("[data-find]")).toBe("F");
    expect(await visible(p, PH)).toBe(true);
    await p.fill("[data-find]", "");
    await p.focus(".dg-vp");
    await p.keyboard.press("f");
    await settled(p);
    expect(await visible(p, PH)).toBe(false);
    expect(await p.getAttribute('[data-z="max"]', "aria-pressed")).toBe("true");
    await p.keyboard.press("f");
    await settled(p);
    expect(await visible(p, PH)).toBe(true);
    await p.context().close();
  }, 30_000);

  it("the workspace list collapses to a 40px strip, the Workspaces table gets the width, and a reload and a fresh browser keep it", async () => {
    if (!browser) return;
    const tableW = (p: Page) =>
      p.$eval(".tablewrap", (e) => Math.round(e.getBoundingClientRect().width));
    const p = await open({ path: "/" });
    const w0 = await tableW(p);
    expect(
      await p.$eval(".sidebar", (e) => e.getBoundingClientRect().width),
    ).toBe(260);
    await p.click("#ws-toggle");
    await settled(p);
    expect(
      await p.$eval(".sidebar", (e) => e.getBoundingClientRect().width),
    ).toBe(40);
    expect(await p.getAttribute("#ws-toggle", "aria-expanded")).toBe("false");
    expect(await visible(p, "#ws-list")).toBe(false);
    expect(await tableW(p)).toBe(w0 + 220);
    await until(
      "graph.workspaces to be saved as collapsed",
      async () =>
        (await p.evaluate(
          async (u) => (await (await fetch(u)).json()).graph?.workspaces,
          api("/api/settings"),
        )) === "collapsed",
    );
    await p.reload();
    await p.waitForSelector("#repo-table tr.repo");
    expect(
      await p.$eval(".sidebar", (e) => e.getBoundingClientRect().width),
    ).toBe(40);
    await p.context().close();

    const q = await open({ keep: true, path: "/" });
    await q.waitForFunction(
      () =>
        document.querySelector(".sidebar")!.getBoundingClientRect().width ===
        40,
    );
    await q.click("#ws-toggle");
    await settled(q);
    expect(
      await q.$eval(".sidebar", (e) => e.getBoundingClientRect().width),
    ).toBe(260);
    expect(await visible(q, "#ws-list")).toBe(true);
    await q.context().close();
  }, 45_000);
});

describe("Fit follows the size on maximize and restore (a consumer's dev.30 finding)", () => {
  it("a big graph at 1920×640: Fit fits it (below 35%), maximized Fit zooms higher, and the fitted view refits on maximize and restore", async () => {
    if (!browser) return;
    const p = await open({ ws: "big", width: 1920, height: 640 });
    const z0 = await fit(p);
    expect(z0).toBeLessThan(35);
    const fits = () =>
      p.evaluate(() => {
        const vp = document.querySelector(".dg-vp")!.getBoundingClientRect();
        const w = document.querySelector(".dg-world")!.getBoundingClientRect();
        const ok =
          w.right <= vp.right + 1 &&
          w.bottom <= vp.bottom + 1 &&
          w.left >= vp.left - 1 &&
          w.top >= vp.top - 1;
        return ok
          ? true
          : JSON.stringify({
              vp: vp.toJSON(),
              w: w.toJSON(),
              st: (document.querySelector(".dg-world") as HTMLElement).style
                .cssText,
            });
      });
    expect(await fits()).toBe(true);

    await p.click('[data-z="max"]');
    await settled(p);
    const zMax = await zoom(p);
    expect(zMax).toBeGreaterThan(z0);
    expect(await fits()).toBe(true);
    expect(await fit(p)).toBe(zMax);

    await p.click('[data-z="max"]');
    await settled(p);
    expect(await zoom(p)).toBe(z0);
    expect(await fits()).toBe(true);
    await p.context().close();
  }, 45_000);
});

const scopeLine = (p: Page) =>
  p.evaluate(() =>
    ["#org-crumb", "#ws-pill", "#env-btn"]
      .map((s) => document.querySelector<HTMLElement>(s))
      .filter((e): e is HTMLElement => !!e && !e.hidden)
      .map(
        (e) =>
          (e.querySelector(".den-org-name") ?? e.querySelector(".den-vn"))
            ?.textContent ?? "",
      )
      .filter(Boolean)
      .join(" / "),
  );

describe("R20 page headers (0.3.0-dev.32)", () => {
  it.each([
    ["/?ws=main", "Projects"],
    ["/local-dev?ws=main", "Projects"],
    ["/graph?ws=main", "Graph"],
    ["/services", "Services"],
    ["/logs", "Logs"],
    ["/verify", "Checks"],
    ["/test-runs", "Tests"],
    ["/environments", "Environments"],
    ["/release", "Releases"],
  ])(
    "%s: one visible h1 in the prototype's .ph (600 22px/1.2), a 13px muted scope line under it",
    async (url, title) => {
      if (!browser) return;
      const ctx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
      });
      await signIn(
        ctx,
        path.join(tmp, "home", ".den"),
        `http://localhost:${port}`,
      );
      await ctx.addInitScript((v) => {
        try {
          localStorage.setItem("den-changelog-seen", v);
        } catch {
          /* empty */
        }
      }, latest);
      const p = await ctx.newPage();
      await p.goto(api(url));
      await p.waitForSelector("#den-content > .ph h1");
      const oneWs = /^\/(\?|local-dev|graph)/.test(url);
      await p.waitForFunction((oneWs) => {
        const sub =
          document.querySelector("#den-content > .ph .sub")?.textContent ?? "";
        if (oneWs) return /(^|\/ )main \/ local$/.test(sub);
        const line = ["#org-crumb", "#ws-pill", "#env-btn"]
          .map((s) => document.querySelector<HTMLElement>(s))
          .filter((e): e is HTMLElement => !!e && !e.hidden)
          .map(
            (e) =>
              (e.querySelector(".den-org-name") ?? e.querySelector(".den-vn"))
                ?.textContent ?? "",
          )
          .filter(Boolean)
          .join(" / ");
        return sub !== "" && sub === line && line.includes(" / ");
      }, oneWs);
      const h = await p.evaluate(() => {
        const main = document.getElementById("den-content")!;
        const ph = main.querySelector<HTMLElement>(":scope > .ph")!;
        const h1 = ph.querySelector("h1")!;
        const sub = ph.querySelector<HTMLElement>(".sub")!;
        const cs = getComputedStyle(h1);
        const ss = getComputedStyle(sub);
        const r = h1.getBoundingClientRect();
        const m = main.getBoundingClientRect();
        return {
          h1s: document.querySelectorAll("h1").length,
          first: main.firstElementChild === ph,
          text: h1.textContent,
          visible: r.width > 0 && r.height > 0,
          font: [cs.fontWeight, cs.fontSize, cs.lineHeight],
          sub: sub.textContent,
          subFont: [ss.fontSize, ss.marginTop],
          inset: [Math.round(r.top - m.top), Math.round(r.left - m.left)],
        };
      });
      expect(h).toEqual({
        h1s: 1,
        first: true,
        text: title,
        visible: true,
        font: ["600", "22px", "26.4px"],
        sub: expect.any(String),
        subFont: ["13px", "4px"],
        inset: [20, 24],
      });
      if (oneWs) expect(h.sub).toMatch(/(^|\/ )main \/ local$/);
      else expect(h.sub).toBe(await scopeLine(p));
      await ctx.close();
    },
    30_000,
  );
});

describe("R22: the Graph page (Ward 2026-11-05)", () => {
  it("the rail's Graph lands on /graph: the graph alone, full width; Workspaces keeps its list, actions and table, and no graph (R24)", async () => {
    if (!browser) return;
    const p = await open({ width: 1440, height: 900, path: "/" });
    for (const sel of [
      ".sidebar",
      ".cmd-bar",
      ".content-header",
      "#repo-table",
    ])
      expect([sel, await visible(p, sel)]).toEqual([sel, true]);
    expect(await p.$$eval("#dep-graph-wrap, .dg-card", (e) => e.length)).toBe(
      0,
    );
    const localW = await p.$eval(
      ".tablewrap",
      (e) => e.getBoundingClientRect().width,
    );

    await p.click('.den-ni[data-nav="graph"]');
    await p.waitForURL(/\/graph/);
    await p.waitForSelector(".dg-card");
    expect(new URL(p.url()).pathname).toBe("/graph");
    expect(
      await p.getAttribute('.den-ni[data-nav="graph"]', "aria-current"),
    ).toBe("page");
    expect(await p.title()).toMatch(/ · Graph$/);
    expect(await p.textContent("#den-content > .ph h1")).toBe("Graph");
    for (const sel of [
      ".sidebar",
      ".cmd-bar",
      "#repo-table",
      ".content-header",
    ])
      expect([sel, await visible(p, sel)]).toEqual([sel, false]);
    const g = await p.evaluate(() => {
      const vp = document.querySelector(".dg-vp")!.getBoundingClientRect();
      const m = document.getElementById("den-content")!.getBoundingClientRect();
      return { w: vp.width, main: m.width };
    });
    expect(g.w).toBeGreaterThan(localW + 200);
    expect(g.w).toBeGreaterThan(g.main - 60);
    await p.click('[data-z="max"]');
    await settled(p);
    expect(await visible(p, "#den-content > .ph")).toBe(false);
    await p.focus(".dg-vp");
    await p.keyboard.press("Escape");
    await settled(p);
    expect(await visible(p, "#den-content > .ph")).toBe(true);
    await p.context().close();
  }, 45_000);
});

async function page(url: string, w = 1440, h = 900): Promise<Page> {
  const ctx = await browser!.newContext({ viewport: { width: w, height: h } });
  await signIn(ctx, path.join(tmp, "home", ".den"), `http://localhost:${port}`);
  await ctx.addInitScript((v) => {
    try {
      localStorage.setItem("den-changelog-seen", v);
    } catch {
      /* empty */
    }
  }, latest);
  const p = await ctx.newPage();
  await p.goto(api(url));
  return p;
}
const setScope = (scope: string) =>
  fetch(api("/api/scope"), {
    method: "POST",
    headers: { ...auth(), "Content-Type": "application/json" },
    body: JSON.stringify({ scope }),
  });

describe("page tabs: the WAI-ARIA tabs pattern (0.3.0-dev.33)", () => {
  it("no empty tablist stub: the shell makes page tabs only when a page asks, wired the same way", async () => {
    if (!browser) return;
    const p = await page("/services");
    await p.waitForSelector("#den-content > .ph h1");
    const lists = () =>
      p.$$eval('[role="tablist"]', (els) =>
        els.map((e) => ({
          cls: e.className,
          label:
            !!e.getAttribute("aria-label") ||
            !!e.getAttribute("aria-labelledby"),
          tabs: e.querySelectorAll('[role="tab"]').length,
        })),
      );
    expect((await lists()).filter((l) => /ptabs/.test(l.cls))).toEqual([]);
    expect(await p.$(".den-ptabs")).toBeNull();

    await p.evaluate(() => {
      const main = document.getElementById("den-content")!;
      for (const id of ["one", "two", "three"]) {
        const d = document.createElement("div");
        d.id = "demo-" + id;
        d.textContent = id;
        main.appendChild(d);
      }
      (
        window as unknown as {
          denShell: {
            pageHeader(): { tabs(spec: unknown): unknown };
          };
        }
      ).denShell
        .pageHeader()
        .tabs({
          label: "Demo",
          tabs: ["one", "two", "three"].map((id) => ({
            id,
            label: id,
            panel: document.getElementById("demo-" + id),
          })),
          selected: "two",
        });
    });
    const made = await p.evaluate(() => {
      const list = document.querySelector<HTMLElement>(".ptabs.den-ptabs")!;
      const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
      return {
        afterHeader: list.previousElementSibling?.classList.contains("ph"),
        label: list.getAttribute("aria-label"),
        tabs: tabs.map((t) => {
          const pnl = document.getElementById(
            t.getAttribute("aria-controls")!,
          )!;
          return [
            t.textContent,
            t.getAttribute("aria-selected"),
            t.getAttribute("tabindex"),
            pnl.getAttribute("role"),
            pnl.getAttribute("aria-labelledby") === t.id,
            pnl.hidden,
          ];
        }),
      };
    });
    expect(made).toEqual({
      afterHeader: true,
      label: "Demo",
      tabs: [
        ["one", "false", "-1", "tabpanel", true, true],
        ["two", "true", "0", "tabpanel", true, false],
        ["three", "false", "-1", "tabpanel", true, true],
      ],
    });
    await p.focus('.den-ptabs [aria-selected="true"]');
    for (const [key, want] of [
      ["End", "three"],
      ["ArrowRight", "one"],
      ["ArrowLeft", "three"],
      ["Home", "one"],
    ]) {
      await p.keyboard.press(key);
      expect([
        key,
        await p.evaluate(() => [
          document.activeElement?.textContent,
          document.querySelector('.den-ptabs [aria-selected="true"]')
            ?.textContent,
          [...document.querySelectorAll<HTMLElement>("[id^='demo-']")]
            .filter((e) => !e.hidden)
            .map((e) => e.id),
        ]),
      ]).toEqual([key, [want, want, ["demo-" + want]]]);
    }
    await p.context().close();
  }, 30_000);
});

describe("the Graph page follows the top bar's workspace scope (0.3.0-dev.33)", () => {
  const sub = (p: Page) =>
    p.textContent("#den-content > .ph .sub").then((s) => s ?? "");
  const repos = (p: Page) =>
    p.$$eval(".dg-card", (els) => [
      ...new Set(
        els.map(
          (e) =>
            (e as HTMLElement).dataset.id?.split("/")[0] ??
            (e as HTMLElement).dataset.repo,
        ),
      ),
    ]);

  it("All active: every active workspace, its line naming All active; one picked: that one; ?ws= still wins; Workspaces keeps its one", async () => {
    if (!browser) return;
    await setScope("all");
    try {
      let p = await page("/graph");
      await p.waitForSelector(".dg-card");
      await p.waitForFunction(() =>
        /All active \/ local$/.test(
          document.querySelector("#den-content > .ph .sub")?.textContent ?? "",
        ),
      );
      expect(await sub(p)).toMatch(/(^|\/ )All active \/ local$/);
      expect(await p.textContent("#ws-pill .den-vn")).toBe("All active");
      expect((await repos(p)).sort()).toEqual([...REPOS, ...BIG].sort());
      await p.context().close();

      p = await page("/graph?ws=main");
      await p.waitForSelector(".dg-card");
      await p.waitForFunction(() =>
        /(^|\/ )main \/ local$/.test(
          document.querySelector("#den-content > .ph .sub")?.textContent ?? "",
        ),
      );
      expect((await repos(p)).sort()).toEqual([...REPOS].sort());
      await p.context().close();

      p = await page("/local-dev");
      await p.waitForSelector("#repo-table tr.repo");
      await p.waitForFunction(() =>
        /(^|\/ )main \/ local$/.test(
          document.querySelector("#den-content > .ph .sub")?.textContent ?? "",
        ),
      );
      expect(
        (
          await p.$$eval("#repo-table tr.repo", (rs) =>
            rs.map((r) => (r as HTMLElement).dataset.repo!),
          )
        ).sort(),
      ).toEqual([...REPOS].sort());
      await p.context().close();

      await setScope("big");
      p = await page("/graph");
      await p.waitForSelector(".dg-card");
      await p.waitForFunction(() =>
        /(^|\/ )big \/ local$/.test(
          document.querySelector("#den-content > .ph .sub")?.textContent ?? "",
        ),
      );
      expect((await repos(p)).sort()).toEqual([...BIG].sort());
      expect(await p.textContent("#ws-pill .den-vn")).toBe("big");
      await p.context().close();
    } finally {
      await setScope("all");
    }
  }, 60_000);
});

describe("group boxes fit their content (0.3.0-dev.33)", () => {
  it("each repo box ends its padding below its lowest card; each org box likewise", async () => {
    if (!browser) return;
    const p = await page("/graph?ws=main");
    await p.waitForSelector(".dg-grp.dg-repo");
    await settled(p);
    const boxes = await p.evaluate(() => {
      const px = (e: HTMLElement, k: "top" | "left" | "width" | "height") =>
        parseFloat(e.style[k]);
      const cards = [...document.querySelectorAll<HTMLElement>(".dg-card")];
      return [...document.querySelectorAll<HTMLElement>(".dg-grp")].map((g) => {
        const top = px(g, "top"),
          left = px(g, "left"),
          bottom = top + px(g, "height"),
          right = left + px(g, "width");
        const inside = cards.filter(
          (c) =>
            px(c, "top") >= top &&
            px(c, "left") >= left &&
            px(c, "top") + px(c, "height") <= bottom &&
            px(c, "left") + px(c, "width") <= right,
        );
        const rows = new Set(inside.map((c) => px(c, "top")));
        const lowest = Math.max(
          ...inside.map((c) => px(c, "top") + px(c, "height")),
        );
        return {
          kind: g.classList.contains("dg-repo") ? "repo" : "org",
          rows: rows.size,
          slack: Math.round(bottom - lowest),
        };
      });
    });
    const repo = boxes.filter((b) => b.kind === "repo");
    expect(repo.length).toBe(REPOS.length);
    for (const b of repo)
      expect(b).toEqual({ kind: "repo", rows: 1, slack: 14 });
    for (const b of boxes.filter((x) => x.kind === "org"))
      expect(b.slack).toBe(14 + 18);
    await p.context().close();
  }, 30_000);
});

describe("Fit reserves the legend and the zoom group (0.3.0-dev.33)", () => {
  it("a tall graph, a legend on several lines: after Fit no card or group sits under them", async () => {
    if (!browser) return;
    const p = await page("/graph?ws=big", 1280, 800);
    await p.waitForSelector(".dg-card");
    try {
      const worldSize = () =>
        p.$eval(".dg-world", (e) => {
          const s = (e as HTMLElement).style;
          return `${s.width}x${s.height}`;
        });
      const down = await worldSize();
      await p.click('[data-seg="dir"] [data-v="right"]');
      await p.waitForFunction((was) => {
        const s = document.querySelector<HTMLElement>(".dg-world")!.style;
        return `${s.width}x${s.height}` !== was;
      }, down);
      await settled(p);
      const oneLineH = await p.evaluate(
        () =>
          document.querySelector(".dg-legend")!.getBoundingClientRect().height,
      );
      await p.addStyleTag({ content: ".dg-legend { max-width: 64px; }" });
      await p.click('[data-z="fit"]');
      await settled(p);
      const r = await p.evaluate(() => {
        const top = Math.min(
          document.querySelector(".dg-legend")!.getBoundingClientRect().top,
          document.querySelector(".dg-zoom")!.getBoundingClientRect().top,
        );
        const under = [
          ...document.querySelectorAll<HTMLElement>(".dg-grp, .dg-card"),
        ]
          .map((e) => e.getBoundingClientRect().bottom)
          .filter((b) => b > top - 0.5);
        const legendH = document
          .querySelector(".dg-legend")!
          .getBoundingClientRect().height;
        return { under: under.length, legendH };
      });
      expect(r.legendH).toBeGreaterThan(oneLineH + 8);
      expect(r.under).toBe(0);
    } finally {
      const saved = p.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/settings",
      );
      await p.click('[data-seg="dir"] [data-v="down"]');
      await saved;
      await p.context().close();
    }
  }, 30_000);
});
