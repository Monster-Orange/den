import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { enCatalog } from "./helpers/en-catalog.js";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { startDenServer } from "../../child-servers.js";
import { signIn } from "./helpers/signed-in.js";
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
      "active: [ws-a, ws-b, ws-c, a-project-whose-name-is-far-too-long-for-the-menu-row]",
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
      "  a-project-whose-name-is-far-too-long-for-the-menu-row:",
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
    const { webkit } = await import("playwright");
    browser = await launchBrowser(webkit);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [server] });
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function open(
  url: string,
  size = { width: 1440, height: 800 },
  touch = false,
  configDelayMs = 0,
): Promise<{ p: Page; writes: string[]; configServed: Promise<void> }> {
  const ctx = await browser!.newContext({
    viewport: size,
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
  });
  let served = () => {};
  const configServed = new Promise<void>((res) => (served = res));
  if (configDelayMs)
    await ctx.route("**/api/*/config", async (r) => {
      await new Promise((res) => setTimeout(res, configDelayMs));
      await r.continue();
    });
  await signIn(ctx, stateDir(), base());
  const [newest] = await getJson<{ version: string }[]>("/api/changelog");
  const latest = newest?.version;
  await ctx.addInitScript((v) => {
    try {
      localStorage.setItem("den-changelog-seen", v);
    } catch {
      /* empty */
    }
  }, latest ?? "");
  const p = await ctx.newPage();
  p.on("requestfinished", (r) => {
    if (/^\/api\/[^/]+\/config$/.test(new URL(r.url()).pathname)) served();
  });
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET")
      writes.push(
        `${r.method()} ${new URL(r.url()).pathname} ${r.postData() ?? ""}`,
      );
  });
  await p.goto(`http://127.0.0.1:${port}${url}`);
  await settled(p);
  await p.evaluate(() =>
    (window as unknown as { closeChangelog?: () => void }).closeChangelog?.(),
  );
  return { p, writes, configServed };
}

async function settled(p: Page): Promise<void> {
  await p.waitForSelector("#ws-pill:not([hidden])");
  await p.waitForSelector("#org-crumb:not([hidden])", { state: "attached" });
}

const LONG = "a-project-whose-name-is-far-too-long-for-the-menu-row";

async function checkedRow(p: Page) {
  return p.$eval('[role="menuitemradio"][aria-checked="true"]', (row) => {
    const r = row.getBoundingClientRect();
    const l = row.firstElementChild!;
    const lr = l.getBoundingClientRect();
    const cs = getComputedStyle(row);
    const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
    const parts = Array.from(row.children).map((c) => ({
      cls: (c as HTMLElement).className,
      h: c.getBoundingClientRect().height,
    }));
    const after = getComputedStyle(row, "::after");
    return {
      text: l.textContent,
      zoom: parseFloat(getComputedStyle(document.documentElement).zoom || "1"),
      rowH: r.height,
      padY: parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom),
      line,
      parts,
      labelRight: lr.right,
      rowRight: r.right,
      mark: after.content,
      markPos: after.position,
      markTransform: after.transform,
      coarse: matchMedia("(pointer: coarse)").matches,
    };
  });
}

async function pick(p: Page, name: string) {
  await p.click("#ws-pill");
  await p.waitForSelector('[role="menuitemradio"]');
  await Promise.all([
    p.waitForNavigation(),
    p.getByRole("menuitemradio", { name, exact: true }).click(),
  ]);
  await p.waitForSelector("#ws-pill:not([hidden])");
}

describe.each([
  [820, 1180, 1, true],
  [1024, 1366, 1, true],
  [1180, 820, 1, true],
  [768, 1024, 1, false],
  [820, 1180, 1, false],
  [1180, 820, 1.25, false],
])(
  "project drop-down at %i x %i (text %f, touch %s) in WebKit",
  (width, height, zoom, touch) => {
    it("the checkmark stays on its row's line", async () => {
      if (!browser) return;
      const { p } = await open("/services", { width, height }, touch);
      if (zoom !== 1) {
        await p.addInitScript((z) => {
          document.addEventListener("DOMContentLoaded", () => {
            const st = document.createElement("style");
            st.textContent = `html { zoom: ${z}; }`;
            document.head.appendChild(st);
          });
        }, zoom);
        await p.reload();
        await settled(p);
      }
      await p.waitForSelector("#ws-pill:not([hidden])");
      for (const name of ["ws-b", LONG]) {
        await pick(p, name);
        await p.click("#ws-pill");
        await p.waitForSelector('[role="menuitemradio"][aria-checked="true"]');
        const row = await checkedRow(p);
        expect(row.text).toBe(`${name} ${enCatalog()["ws.defaultTag"]}`);
        expect(row.mark).toMatch(/✓/);
        expect(row.zoom).toBeCloseTo(zoom, 2);
        expect(row.coarse).toBe(touch);
        expect(row.markPos).toBe("static");
        expect(row.markTransform).toBe("none");
        const dir = process.env.DEN_PROBE_DIR;
        const tag = `${name === LONG ? "long" : "short"}-${width}x${height}-t${zoom}${touch ? "-touch" : ""}`;
        if (dir) {
          fs.mkdirSync(dir, { recursive: true });
          await p.screenshot({ path: path.join(dir, `picker-${tag}.png`) });
          fs.appendFileSync(
            path.join(dir, "picker-rows.jsonl"),
            JSON.stringify({ tag, ...row }) + "\n",
          );
        }
        expect(row.rowH).toBeLessThan(row.line * 1.5 + row.padY);
        for (const part of row.parts)
          expect(part.h).toBeLessThan(row.line * 1.5);
        expect(row.labelRight).toBeLessThan(row.rowRight - 8);
        await p.keyboard.press("Escape");
      }
      await p.context().close();
    }, 60_000);
  },
);

const LONG_CO = "A company whose name is far too long for the menu row";
describe.each([
  [1024, 1366, 1, true, 0],
  [1180, 820, 1, true, 0],
  [1366, 1024, 1, true, 0],
  [1366, 1024, 1, false, 0],
  [1366, 1024, 1, false, 2000],
])(
  "company drop-down at %i x %i (text %f, touch %s, config %i ms late) in WebKit",
  (width, height, zoom, touch, configDelayMs) => {
    it("the checkmark stays on its row's line", async () => {
      if (!browser) return;
      const { p, configServed } = await open(
        "/services",
        { width, height },
        touch,
        configDelayMs,
      );
      if (zoom !== 1) {
        await p.addInitScript((z) => {
          document.addEventListener("DOMContentLoaded", () => {
            const st = document.createElement("style");
            st.textContent = `html { zoom: ${z}; }`;
            document.head.appendChild(st);
          });
        }, zoom);
        await p.reload();
        await settled(p);
      }
      for (const [picked, name] of [
        ["acme", "Acme"],
        ["long", LONG_CO],
      ]) {
        await p.evaluate(
          ([id, long]) => {
            const w = window as unknown as {
              denShell: { setOrgs: (o: unknown[], id: string) => void };
            };
            w.denShell.setOrgs(
              [
                { id: "acme", title: "Acme", workspaces: 3 },
                { id: "long", title: long, workspaces: 12 },
              ],
              id,
            );
          },
          [picked, LONG_CO],
        );
        await p.waitForSelector("#org-crumb[aria-haspopup]");
        await p.click("#org-crumb");
        await p.waitForSelector('[role="menuitemradio"][aria-checked="true"]');
        const row = await checkedRow(p);
        expect(row.text).toBe(name);
        expect(row.mark).toMatch(/✓/);
        expect(row.coarse).toBe(touch);
        const dir = process.env.DEN_PROBE_DIR;
        const tag = `org-${picked}-${width}x${height}-t${zoom}${touch ? "-touch" : ""}`;
        if (dir) {
          fs.mkdirSync(dir, { recursive: true });
          await p.screenshot({ path: path.join(dir, `picker-${tag}.png`) });
          fs.appendFileSync(
            path.join(dir, "picker-rows.jsonl"),
            JSON.stringify({ tag, ...row }) + "\n",
          );
        }
        expect(row.markPos).toBe("static");
        expect(row.rowH).toBeLessThan(row.line * 1.5 + row.padY);
        for (const part of row.parts)
          expect(part.h).toBeLessThan(row.line * 1.5);
        expect(row.labelRight).toBeLessThan(row.rowRight - 8);
        await p.keyboard.press("Escape");
      }
      await configServed;
      await p.evaluate(
        () => new Promise((res) => requestAnimationFrame(() => res(null))),
      );
      expect(await p.locator("#org-crumb[aria-haspopup]").count()).toBe(1);
      await p.context().close();
    }, 60_000);
  },
);
