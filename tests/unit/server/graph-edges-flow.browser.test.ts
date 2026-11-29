import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, BrowserContextOptions, Page } from "playwright";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-flow-")));
  const root = path.join(tmp, "dist");
  const repos = path.join(tmp, "repos");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    "environments: [local]\ngithub_org: acme\n",
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    ["shop", "billing"].map((n) => `${n}:\n  gh: acme/${n}\n`).join(""),
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [main]",
      "focus: main",
      "workspaces:",
      "  main:",
      "    services:",
      ...["shop", "billing"].flatMap((n) => [
        `      ${n}:`,
        "        mode: dev-managed",
        `        path: ${path.join(repos, n)}`,
      ]),
      "",
    ].join("\n"),
  );
  const svc = (s: string, deps: string[] = []) =>
    `  ${s}:\n` +
    (deps.length ? `    depends_on: [${deps.join(", ")}]\n` : "") +
    `    commands:\n      local:\n        up: "true"\n`;
  write(
    path.join(repos, "shop", ".den.yml"),
    "name: shop\nservices:\n" + svc("api", ["shop/worker"]) + svc("worker"),
  );
  write(
    path.join(repos, "billing", ".den.yml"),
    "name: billing\nservices:\n" + svc("api"),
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

const EDGE = 'path.dg-e[data-f="shop/api"][data-t="shop/worker"]';
const FLOW = 'path.dg-flow[data-f="shop/api"][data-t="shop/worker"]';

async function graph(o: BrowserContextOptions = {}): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1440, height: 900 },
    ...o,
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
  await p.goto(api("/graph?ws=main"));
  await p.waitForSelector(EDGE, { state: "attached" });
  await p.waitForTimeout(300);
  return p;
}
async function select(p: Page, id: string): Promise<void> {
  await p.click(`.dg-card[data-id="${id}"]`, { timeout: 8_000 });
  await p.waitForTimeout(200);
}

describe("R22b-2: a selected card's edges flow from data-f to data-t", () => {
  it("the lit edge's overlay animates, its dashoffset decreasing; nothing flows before a selection", async () => {
    if (!browser) return;
    const p = await graph();
    const anim = () =>
      p.$eval(FLOW, (e) => {
        const cs = getComputedStyle(e);
        return { name: cs.animationName, display: cs.display };
      });
    expect(await anim()).toEqual({ name: "none", display: "none" });

    for (const id of ["shop/api", "shop/worker"]) {
      await select(p, id);
      expect(await p.$eval(EDGE, (e) => e.classList.contains("hl"))).toBe(true);
      expect(await anim()).toEqual({ name: "dg-flow", display: "inline" });
    }
    const colours = await p.evaluate(
      ([a, b]) => [
        getComputedStyle(document.querySelector(a)!).stroke,
        getComputedStyle(document.querySelector(b)!).stroke,
      ],
      [EDGE, FLOW],
    );
    expect(colours[1]).toBe(colours[0]);

    const look = await p.evaluate(
      ([a, b]) => {
        const base = getComputedStyle(document.querySelector(a)!);
        const flow = getComputedStyle(document.querySelector(b)!);
        return {
          baseOpacity: parseFloat(base.strokeOpacity),
          flowOpacity: parseFloat(flow.strokeOpacity),
          wider: parseFloat(flow.strokeWidth) > parseFloat(base.strokeWidth),
        };
      },
      [EDGE, FLOW],
    );
    expect(look.baseOpacity).toBeLessThanOrEqual(0.4);
    expect(look.flowOpacity).toBe(1);
    expect(look.wider).toBe(true);

    const offs: number[] = [];
    for (let i = 0; i < 6; i++) {
      offs.push(
        await p.$eval(FLOW, (e) =>
          parseFloat(getComputedStyle(e).strokeDashoffset),
        ),
      );
      await p.waitForTimeout(90);
    }
    const steps = offs.slice(1).map((v, i) => v - offs[i]);
    expect(steps.filter((d) => d < 0 && d > -10).length).toBeGreaterThan(0);
    expect(steps.filter((d) => d > 0 && d < 10)).toEqual([]);
    await p.context().close();
  }, 45_000);

  it("under reduced motion nothing moves: the lit edge stays thicker in the accent colour", async () => {
    if (!browser) return;
    const p = await graph({ reducedMotion: "reduce" });
    await select(p, "shop/api");
    const r = await p.evaluate(
      ([a, b]) => {
        const base = getComputedStyle(document.querySelector(a)!);
        const probe = document.createElement("span");
        probe.style.color = "var(--accent)";
        document.body.appendChild(probe);
        const accent = getComputedStyle(probe).color;
        probe.remove();
        return {
          flow: getComputedStyle(document.querySelector(b)!).animationName,
          width: base.strokeWidth,
          opacity: base.strokeOpacity,
          accent: base.stroke === accent,
        };
      },
      [EDGE, FLOW],
    );
    expect(r).toEqual({
      flow: "none",
      width: "3px",
      opacity: "1",
      accent: true,
    });
    await p.context().close();
  }, 30_000);
});

describe("R22b-1: the edge layer paints above the frames and the cards", () => {
  it("at the arrowhead over the shop frame, the edge layer is on top; cards under it stay clickable", async () => {
    if (!browser) return;
    const p = await graph();
    const tip = await p.$eval(EDGE, (e) => {
      const path = e as SVGPathElement;
      const len = path.getTotalLength();
      const pt = path.getPointAtLength(Math.max(0, len - 3));
      const m = path.getScreenCTM()!;
      return { x: pt.x * m.a + m.e, y: pt.y * m.d + m.f };
    });
    const under = await p.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.closest(".dg-grp, .dg-card")
          ?.className ?? "",
      tip,
    );
    expect(under).toMatch(/dg-(grp|card)/);
    const top = await p.evaluate(({ x, y }) => {
      const svg = document.querySelector<SVGElement>(".dg-world > svg")!;
      svg.style.pointerEvents = "auto";
      const hit = document.elementFromPoint(x, y);
      svg.style.pointerEvents = "";
      return hit?.closest("svg") === svg;
    }, tip);
    expect(top).toBe(true);

    const box = (await (await p.$(
      '.dg-card[data-id="shop/worker"]',
    ))!.boundingBox())!;
    await p.mouse.click(tip.x, box.y + 4);
    await p.waitForTimeout(200);
    expect(
      await p.$eval('.dg-card[data-id="shop/worker"]', (e) =>
        e.classList.contains("sel"),
      ),
    ).toBe(true);
    await p.context().close();
  }, 30_000);
});
