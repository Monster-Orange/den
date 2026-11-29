/**
 * D17 in a real browser: a Den with no owner and web.allowed_github_org,
 * opened only at its edge URL.
 *  - The signed-out page leads with Connect your GitHub account and This
 *    is my computer.
 *  - This is my computer goes to localhost and straight back (a top-level
 *    round trip, no terminal), the code leaves the address bar, and the
 *    GitHub sign-in starts with that proof: the code to enter shows.
 *  - Approved on (fake) GitHub as a member of the org: signed in, on the
 *    page asked for, and the owner is linked.
 * At 390 px nothing is wider than the window. DEN_SEC2_SHOTS=<dir> saves
 * screenshots. Needs Playwright's chromium (DEN_D17_BROWSER=firefox or
 * webkit runs it there); DEN_SKIP_BROWSER_TESTS=1 skips
 * it. A fake GitHub on localhost (never github.com); no code is printed.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { readWebOwner } from "../../../src/shared/web/web-owner.js";
import { startDenServer } from "../../child-servers.js";
import { startFakeGithub, type FakeGithub } from "./helpers/fake-github.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
const SHOTS = process.env.DEN_SEC2_SHOTS ?? "";
// A hyphenated product name (0.4.21-dev.1): every page's scripts must
// still parse once __DEN_CLI__ is filled with it.
const EDGE = "acme-den.acme.localhost";
const ENGINE_NAME = (
  ["firefox", "webkit"].includes(process.env.DEN_D17_BROWSER ?? "")
    ? process.env.DEN_D17_BROWSER
    : "chromium"
) as "chromium" | "firefox" | "webkit";
let browser: Browser | null = null;
let gh: FakeGithub;
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    // DEN_D17_BROWSER=firefox or webkit (Safari's engine) runs the same
    // round trip there; *.localhost is loopback in both.
    // DEN_PW_WS=ws://localhost:<port>/ uses a browser behind a Playwright
    // run-server instead (the Linux image, when this shell can't start a
    // GUI app: `launchctl managername` isn't Aqua). Its localhost and
    // *.localhost are this machine's (exposeNetwork), as for a local one.
    browser = await launchBrowser(
      pw[ENGINE_NAME],
      ENGINE_NAME === "chromium"
        ? { args: [`--host-resolver-rules=MAP ${EDGE} 127.0.0.1`] }
        : undefined,
    );
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  gh = await startFakeGithub({ interval: 0 });
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-d17-claim-")),
  );
  const root = path.join(tmp, "dist");
  // acme-den keeps its state in ~/.acme-den (HOME below).
  stateDir = path.join(tmp, "home", ".acme-den");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: acme-den\n");
  fs.writeFileSync(
    path.join(root, "config", "acme-den.yml"),
    [
      "environments: [local]",
      // D11: pages say the brand's name, not the CLI name upper-cased.
      "brand:",
      "  name: Acme Den",
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      "  tls: none",
      "web:",
      "  allowed_github_org: acme-co",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(root, "config", "local", "user.yml"),
    "web:\n  github_client_id: Iv23liAcmeTest\n  machine_name: Studio\n",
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
        DEN_HOME: stateDir,
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
        DEN_TEST_GITHUB_URL: gh.url,
      },
    },
    { timeoutMs: 40_000 },
  );
  server = started.server;
  port = started.port;
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server, gh],
    after: () => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

const skip = () => !browser;
const text = async (p: Page, sel: string) =>
  ((await p.textContent(sel)) ?? "").replace(/\s+/g, " ").trim();

const OWNER = { id: 4242, login: "octo-owner" };

describe("Connect your GitHub account, from another machine (D29)", () => {
  it("web.owner_github set: Sign in as @login is the primary button; the localhost one names the machine", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 390, height: 900 },
    });
    const p = await ctx.newPage();
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    // The page's own data (script#den-error), with web.owner_github set
    // as well.
    await p.route(`http://${EDGE}:${port}/settings`, async (route) => {
      const res = await route.fetch();
      const html = await res.text();
      const re = /(<script[^>]*id="den-error"[^>]*>)([\s\S]*?)(<\/script>)/;
      const m = re.exec(html);
      if (!m) throw new Error("no den-error data in the page");
      const data = JSON.parse(m[2]) as unknown;
      const add = (o: unknown): void => {
        if (!o || typeof o !== "object") return;
        const r = o as Record<string, unknown>;
        if (r.state === "claim") r.ownerGithub = "octo-owner";
        for (const v of Object.values(r)) add(v);
      };
      add(data);
      const json = JSON.stringify(data).replace(/</g, "\\u003c");
      await route.fulfill({
        response: res,
        body: html.replace(re, `$1${json}$3`),
      });
    });
    await p.goto(`http://${EDGE}:${port}/settings`);
    await p.waitForSelector("#den-claim-title");
    const buttons = await p.$$eval("#den-gh .acts .den-btn", (bs) =>
      bs.map((b) => ({
        id: b.id,
        text: (b.textContent ?? "").trim(),
        primary: b.classList.contains("primary"),
      })),
    );
    expect(buttons).toEqual([
      { id: "den-gh-start", text: "Sign in as @octo-owner", primary: true },
      {
        id: "den-claim-here",
        text: "On Studio itself: connect GitHub",
        primary: false,
      },
    ]);
    expect(await text(p, "#den-claim-org")).toBe(
      "Members of the acme-co GitHub org can claim it, in a browser on Studio.",
    );
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);
});

describe("Connect your GitHub account, on this computer", () => {
  it("0.4.71: not signed in here, This is my computer's address is the sign-in page for this computer, never a button back to itself", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 900 },
    });
    const p = await ctx.newPage();
    const back = `http://${EDGE}:${port}/settings`;
    const r = await p.goto(
      `http://localhost:${port}/attest?return=${encodeURIComponent(back)}`,
    );
    expect(r?.status()).toBe(401);
    await p.waitForSelector("#den-signin");
    expect(await text(p, "#den-signin-where")).toContain(
      "runs on this computer",
    );
    expect(await p.locator("#den-claim-here").count()).toBe(0);
    expect(await p.locator("#den-claim-title").count()).toBe(0);
    // The way in: `web up` (it opens this page signed in), folded below.
    expect(await p.textContent("#den-signin")).toContain("web up");
    await ctx.close();
  }, 60_000);

  it("leads the signed-out page; This is my computer goes round and starts the sign-in; a member gets in", async () => {
    if (skip()) return;
    gh.orgs["acme-co"] = { [OWNER.login]: "private" };
    const ctx = await browser!.newContext({
      viewport: { width: 390, height: 900 },
    });
    // The person's browser on this machine is signed in at localhost, as
    // `web up` does (0.4.71): /attest hands its code only to a signed-in
    // browser there. The cookie is localhost's alone, so the edge address
    // below is still signed out.
    await signIn(ctx, stateDir, `http://localhost:${port}`);
    const p = await ctx.newPage();
    const errors: string[] = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const r = await p.goto(`http://${EDGE}:${port}/settings`);
    expect(r?.status()).toBe(401);
    await p.waitForSelector("#den-claim-title");
    expect(await text(p, "#den-claim-title")).toBe(
      "Connect your GitHub account",
    );
    expect(await text(p, "#den-claim-lead")).toBe(
      "Acme Den has no owner yet. Connect your GitHub account to make it yours.",
    );
    expect(await p.title()).toMatch(/^Acme Den\b/);
    expect(await text(p, "#den-claim-org")).toBe(
      "Members of the acme-co GitHub org can claim it, from a browser on Studio. Open this page on Studio, or set web.owner_github to sign in from anywhere.",
    );
    // D29: the button that only works on the Den machine says so itself.
    expect(await text(p, "#den-claim-here")).toBe(
      "On Studio itself: connect GitHub",
    );
    expect(await p.getAttribute("#den-claim-here", "class")).toContain(
      "primary",
    );
    expect(await p.locator("#den-claim-note").count()).toBe(0);
    // It comes first: before the where-it-runs line and Approve this computer.
    expect(
      await p.$eval("#den-signin", (el) =>
        [...el.children].findIndex((c) => c.id === "den-gh"),
      ),
    ).toBe(0);
    expect(await p.getAttribute("#den-claim-here", "href")).toBe(
      `http://localhost:${port}/attest?return=${encodeURIComponent(`http://${EDGE}:${port}/settings`)}`,
    );
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (SHOTS)
      await p.screenshot({
        path: path.join(SHOTS, "d17-claim-390.png"),
        fullPage: true,
      });

    await p.click("#den-claim-here");
    // Back on the edge page, with the code gone from the address bar, and
    // the GitHub code to enter showing.
    await p.waitForSelector("#den-gh-code", { timeout: 15_000 });
    expect(p.url()).toBe(`http://${EDGE}:${port}/settings`);
    expect(await p.isVisible("#den-claim-here")).toBe(false);
    const userCode = await text(p, "#den-gh-code");
    expect(userCode).toBe(gh.codes[gh.codes.length - 1].userCode);
    // The copy button sits right beside the code, on its line, at desktop
    // and phone widths, and copies it.
    const beside = () =>
      p.$eval("#den-gh-code", (pre) => {
        const btn = pre.parentElement?.querySelector("button.den-copy");
        if (!btn) return "no copy button in the code's row";
        const a = pre.getBoundingClientRect();
        const b = btn.getBoundingClientRect();
        const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (b.left < a.right) return "button not to the right of the code";
        if (b.left - a.right > 16) return "button not next to the code";
        if (overlap < Math.min(a.height, b.height) * 0.8)
          return "not on one line";
        if (document.documentElement.scrollWidth > window.innerWidth)
          return "page scrolls sideways";
        return "ok";
      });
    for (const width of [1280, 375]) {
      await p.setViewportSize({ width, height: 800 });
      expect(`${width}: ${await beside()}`).toBe(`${width}: ok`);
    }
    if (SHOTS)
      await p.screenshot({
        path: path.join(SHOTS, "d17-code-390.png"),
        fullPage: true,
      });

    gh.approve(userCode, OWNER);
    await p.waitForURL(
      (u) =>
        u.host === `${EDGE}:${port}` &&
        (u.pathname === "/settings" || u.searchParams.has("settings")),
      { timeout: 15_000 },
    );
    await p.waitForFunction(
      () => !document.querySelector("#den-signin"),
      null,
      {
        timeout: 15_000,
      },
    );
    expect(readWebOwner(stateDir)).toMatchObject({ login: "octo-owner" });
    // Signed in, the Settings pop-up opens on its list (a phone); its first pane
    // draws its rows by script, with no script error (none when they failed).
    await p.click(
      'dialog[data-dn-param="settings"][open] nav [data-dn-pane="appearance"]',
    );
    await p.waitForSelector(
      'dialog[data-dn-param="settings"][open] [data-setting]',
      {
        timeout: 15_000,
      },
    );
    expect(errors).toEqual([]);
    const cookies = await ctx.cookies(`http://${EDGE}:${port}`);
    expect(cookies.some((c) => c.name === `den_session_${port}`)).toBe(true);
    await ctx.close();
  }, 60_000);
});
