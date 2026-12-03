import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser } from "playwright";
import { writeWebOwner } from "../../../src/sign-in/web-owner.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
const BROWSERS = ["chromium", "webkit"] as const;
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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-rtfocus-")));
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

const ROWS = 'dialog#dn-settings[open] [data-entry^="agents.runtimes|"]';

async function lastRuntime(b: (typeof BROWSERS)[number]) {
  const ctx = await browsers[b]!.newContext({
    viewport: { width: 1280, height: 600 },
  });
  await signIn(ctx, stateDir, base());
  await ctx.route("**/api/web/waiting", (r) =>
    r.fulfill({ json: { waiting: [] } }),
  );
  await ctx.addInitScript(() => {
    const w = window as unknown as { __flashed: string[] };
    w.__flashed = [];
    new MutationObserver((ms) => {
      for (const m of ms) {
        const el = m.target as Element;
        if (el.classList?.contains("dn-flash"))
          w.__flashed.push(el.getAttribute("data-entry") ?? "");
      }
    }).observe(document, {
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  });
  const p = await ctx.newPage();
  await p.goto(`${base()}/?settings=agents.runtimes`);
  await p.waitForSelector(ROWS, { timeout: 20_000 });
  const ids = await p
    .locator(ROWS)
    .evaluateAll((rs) =>
      rs.map((r) =>
        (r.getAttribute("data-entry") ?? "")
          .slice("agents.runtimes|".length)
          .replace(/\|.*$/, ""),
      ),
    );
  return { ctx, p, ids: [...new Set(ids)] };
}

async function landed(p: import("playwright").Page, id: string) {
  const sel = `dialog#dn-settings[open] [data-entry="agents.runtimes|${id}"]`;
  await p.locator(sel).waitFor({ timeout: 20_000 });
  await p
    .waitForFunction(
      (s) => !!document.querySelector(s)?.contains(document.activeElement),
      sel,
      { timeout: 10_000 },
    )
    .catch(() => {});
  const flashed = await p.evaluate(
    (e) => (window as unknown as { __flashed: string[] }).__flashed.includes(e),
    `agents.runtimes|${id}`,
  );
  const at = await p.locator(sel).evaluate((el) => {
    const r = el.getBoundingClientRect();
    let box = el.parentElement;
    while (
      box &&
      box.localName !== "dialog" &&
      !(
        box.scrollHeight > box.clientHeight &&
        /auto|scroll/.test(getComputedStyle(box).overflowY)
      )
    )
      box = box.parentElement;
    const v = (box ?? document.documentElement).getBoundingClientRect();
    return {
      focusInside: el.contains(document.activeElement),
      inView: r.height > 0 && r.top >= v.top - 1 && r.bottom <= v.bottom + 1,
    };
  });
  return { ...at, flashed };
}

describe("an old Settings › Runtimes link with ?runtime= lands at that runtime's row", () => {
  for (const b of BROWSERS) {
    it(`${b}: the pop-up's own address for the row scrolls to it, flashes it and puts focus in it`, async () => {
      if (skip()) return;
      const { ctx, p, ids } = await lastRuntime(b);
      expect(ids.length).toBeGreaterThan(1);
      const id = ids[ids.length - 1];
      await p.goto(
        `${base()}/?settings=${encodeURIComponent(`agents.runtimes|${id}`)}`,
      );
      expect(await landed(p, id)).toEqual({
        focusInside: true,
        inView: true,
        flashed: true,
      });
      await ctx.close();
    }, 60_000);

    it(`${b}: /settings?runtime=<id>#agents.runtimes scrolls to that row, flashes it and puts focus in it`, async () => {
      if (skip()) return;
      const { ctx, p, ids } = await lastRuntime(b);
      expect(ids.length).toBeGreaterThan(1);
      const id = ids[ids.length - 1];
      await p.goto(
        `${base()}/settings?runtime=${encodeURIComponent(id)}#agents.runtimes`,
      );
      expect(await landed(p, id)).toEqual({
        focusInside: true,
        inView: true,
        flashed: true,
      });
      await ctx.close();
    }, 60_000);
  }
});
