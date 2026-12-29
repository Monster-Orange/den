import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { denAuth } from "./helpers/den-auth.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
const SHOTS = process.env.DEN_ASK_SHOTS
  ? path.join(os.tmpdir(), "ask-shots-302")
  : "";
let browser: Browser | null = null;
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-asksheet-")),
  );
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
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
        DEN_HOME: stateDir,
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
    { timeoutMs: 60_000 },
  );
  server = started.server;
  port = started.port;
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server],
    after: () => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

const base = () => `http://localhost:${port}`;

async function askPage(
  width: number,
  height: number,
  touch: boolean,
  scheme: "light" | "dark" = "light",
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    colorScheme: scheme,
  });
  const p = await ctx.newPage();
  await signInPage(p, stateDir, base());
  await p.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  await p.goto(`${base()}/`);
  const r = await fetch(`${base()}/api/approvals`, {
    method: "POST",
    headers: { "content-type": "application/json", ...denAuth(stateDir) },
    body: JSON.stringify({
      action: "workspace_create",
      args: { name: "web" },
      note: "set up the web project",
    }),
  });
  expect(r.status).toBe(202);
  await p.waitForSelector("#den-ap-dlg[open]", { timeout: 15_000 });
  return p;
}

async function settle(p: Page): Promise<void> {
  await p.click("#den-ap-deny");
  await p.waitForFunction(() => !document.querySelector("#den-ap-dlg[open]"));
  await p.context().close();
}

const rects = (p: Page) =>
  p.evaluate(() => {
    const box = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom };
    };
    return {
      dlg: box("#den-ap-dlg"),
      allow: box("#den-ap-allow"),
      deny: box("#den-ap-deny"),
      later: box("#den-ap-later"),
      vh: window.innerHeight,
      vw: window.innerWidth,
      radius: getComputedStyle(document.getElementById("den-ap-dlg")!)
        .borderTopLeftRadius,
      laterBorder: getComputedStyle(document.getElementById("den-ap-later")!)
        .borderTopColor,
    };
  });

describe("issue 302: the ask on a phone is a bottom sheet with stacked buttons", () => {
  it("at 390px with touch: Allow, Deny and Later are stacked, full width, 32px, in that order, on a sheet at the bottom", async () => {
    if (!browser) return;
    const p = await askPage(390, 844, true);
    const r = await rects(p);
    for (const k of ["allow", "deny", "later"] as const) {
      expect(Math.round(r[k].h)).toBe(32);
      expect(r[k].w).toBeGreaterThanOrEqual(r.dlg.w - 40);
      expect(r[k].x).toBeGreaterThanOrEqual(r.dlg.x);
      expect(r[k].x + r[k].w).toBeLessThanOrEqual(r.dlg.x + r.dlg.w);
    }
    expect(r.allow.y).toBeLessThan(r.deny.y);
    expect(r.deny.y).toBeLessThan(r.later.y);
    expect(r.allow.b).toBeLessThanOrEqual(r.deny.y + 1);
    expect(r.deny.b).toBeLessThanOrEqual(r.later.y + 1);
    expect(Math.round(r.dlg.w)).toBe(r.vw);
    expect(Math.round(r.dlg.b)).toBe(r.vh);
    expect(r.radius).toBe("20px");
    const foot = await p.$$eval("#den-ap-allow", (a) =>
      [...(a[0]!.parentElement?.querySelectorAll("button") ?? [])].map((b) => {
        const r = b.getBoundingClientRect();
        return { id: b.id, y: r.y, h: Math.round(r.height) };
      }),
    );
    expect(foot.length).toBeGreaterThanOrEqual(4);
    for (const b of foot) expect(b.h).toBeLessThanOrEqual(32);
    const top = Math.min(...foot.map((b) => b.y));
    expect(foot.find((b) => b.y === top)?.id).toBe("den-ap-allow");
    expect(r.laterBorder).toBe("rgba(0, 0, 0, 0)");
    const review = await p.$eval("#den-ap-review", (b) => ({
      h: Math.round(b.getBoundingClientRect().height),
      border: getComputedStyle(b).borderTopColor,
    }));
    expect(review.h).toBe(32);
    expect(review.border).toBe("rgba(0, 0, 0, 0)");
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await p.screenshot({ path: path.join(SHOTS, "ask-390-light.png") });
    }
    await settle(p);
  }, 90_000);

  it("at 390px dark: the same sheet", async () => {
    if (!browser || !SHOTS) return;
    const p = await askPage(390, 844, true, "dark");
    const r = await rects(p);
    expect(r.allow.y).toBeLessThan(r.deny.y);
    await p.screenshot({ path: path.join(SHOTS, "ask-390-dark.png") });
    await settle(p);
  }, 90_000);

  it.each(["light", "dark"] as const)(
    "at 390px in the sketch theme, %s: the sheet's top corners follow the theme, 10px",
    async (scheme) => {
      if (!browser) return;
      const p = await askPage(390, 844, true, scheme);
      await p.addStyleTag({
        content: fs.readFileSync(
          path.join(
            __dirname,
            "../../../packages/den-ui/src/themes/sketch.css",
          ),
          "utf8",
        ),
      });
      const radius = await p.evaluate(
        () =>
          getComputedStyle(document.querySelector("#den-ap-dlg")!)
            .borderTopLeftRadius,
      );
      expect(radius).toBe("10px");
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await p.screenshot({
          path: path.join(SHOTS, `ask-390-sketch-${scheme}.png`),
        });
      }
      await settle(p);
    },
    90_000,
  );

  it("at 1280px on a desktop: the dialog is unchanged, one row, centred, 640 wide", async () => {
    if (!browser) return;
    const p = await askPage(1280, 800, false);
    const r = await rects(p);
    expect(Math.round(r.dlg.w)).toBe(640);
    expect(Math.round(r.dlg.x + r.dlg.w / 2)).toBe(640);
    expect(r.later.y).toBeCloseTo(r.deny.y, 0);
    expect(r.deny.y).toBeCloseTo(r.allow.y, 0);
    expect(r.later.x).toBeLessThan(r.deny.x);
    expect(r.deny.x).toBeLessThan(r.allow.x);
    expect(r.allow.h).toBeGreaterThan(32);
    expect(r.radius).not.toBe("20px");
    await settle(p);
  }, 90_000);

  it("at 390px without touch (a narrow desktop window): unchanged", async () => {
    if (!browser) return;
    const p = await askPage(390, 844, false);
    const r = await rects(p);
    expect(r.radius).not.toBe("20px");
    expect(r.allow.h).toBeGreaterThan(32);
    await settle(p);
  }, 90_000);

  it.each([
    [true, 32, 32],
    [false, 44, 100],
  ] as [boolean, number, number][])(
    "issue 3485: at 390px with touch=%s the ask's Report is between %i and %ipx tall",
    async (touch, least, most) => {
      if (!browser) return;
      const p = await askPage(390, 844, touch);
      const report = p
        .getByRole("alertdialog")
        .or(p.getByRole("dialog"))
        .getByRole("button", { name: /^Report/ });
      const h = Math.round((await report.boundingBox())!.height);
      expect(h).toBeGreaterThanOrEqual(least);
      expect(h).toBeLessThanOrEqual(most);
      await settle(p);
    },
    90_000,
  );

  it.each([
    [390, true],
    [1280, false],
  ] as [number, boolean][])(
    "issue 3474: at %ipx, every foot button has the same label size, Report included",
    async (width, touch) => {
      if (!browser) return;
      const p = await askPage(width, 844, touch);
      const dialog = p.getByRole("alertdialog").or(p.getByRole("dialog"));
      const sizes: string[] = [];
      for (const name of [/^Allow$/, /^Deny$/, /^Report an issue/]) {
        const b = dialog.getByRole("button", { name });
        sizes.push(await b.evaluate((e) => getComputedStyle(e).fontSize));
      }
      expect(new Set(sizes).size).toBe(1);
      await settle(p);
    },
    90_000,
  );
});

