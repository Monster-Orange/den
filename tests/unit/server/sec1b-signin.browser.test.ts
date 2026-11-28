/**
 * SEC-1b in a real browser (SEC-1 spec §2): localhost is the canonical
 * loopback name. Sign in through a /auth link on localhost, open a page
 * that needs a session on 127.0.0.1 (a cookie set on localhost isn't sent
 * there): the signed-out page links to the same path on localhost, and one
 * click lands signed in.
 *
 * And the refusal pages stay quiet (a consumer's SEC-1a dogfood): on the
 * 421 "Wrong address" page and on the signed-out page beyond loopback (the
 * edge hostname), the shell frame's own calls would all answer the same
 * refusal, so it starts none of its polls and streams; no /api request
 * answers 421 or 401 after the page loads, and the status chip reads
 * neutral, not "Checking…" forever.
 *
 * The real server on a throwaway distribution with an edge block (org
 * acme: den.acme.localhost). Chromium maps the names to 127.0.0.1.
 * Needs Playwright's chromium; DEN_SKIP_BROWSER_TESTS=1 skips it.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
const EDGE = "den.acme.localhost";
/** Loopback by its name alone, and never one of Den's own names. */
const REBOUND = "evil.localhost";
/** The edge's X-Forwarded-For for a client on another machine (0.4.3). */
const AWAY = { "x-forwarded-for": "203.0.113.7" };
let browser: Browser | null = null;
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    // Issue 191: no host mapped through a launch argument, which a remote
    // browser (DEN_PW_WS) doesn't take: the names here are *.localhost
    // (loopback in Chromium, and shared with a remote one), or served by a
    // route.
    browser = await launchBrowser(chromium, {
      args: [`--host-resolver-rules=MAP ${EDGE} 127.0.0.1`],
    });
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-sec1b-ui-")),
  );
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      "  tls: none",
      "",
    ].join("\n"),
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
    servers: [server],
    after: () => {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

const skip = () => !browser;
const signedIn = (p: Page) =>
  p.evaluate(async () => {
    const r = await fetch("/api/session", { cache: "no-store" });
    return ((await r.json()) as { signedIn?: boolean }).signedIn === true;
  });

describe("a sign-in on this machine too (0.4.71)", () => {
  it("a browser that never signed in: /signin on localhost is the sign-in page, worded for this computer; a page still reads", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const p = await ctx.newPage();
    const r = await p.goto(
      `http://localhost:${port}/signin?next=%2F%3Fsettings%3Dappearance`,
    );
    expect(r?.status()).toBe(401);
    await p.waitForSelector("#den-signin");
    expect(await p.textContent("#den-signin-where")).toContain(
      "runs on this computer",
    );
    expect(await signedIn(p)).toBe(false);
    const page = await p.goto(`http://localhost:${port}/?settings=appearance`);
    expect(page?.status()).toBe(200);
    expect(await signedIn(p)).toBe(false);
    // Signed in through the one-time link: /signin goes on to its page.
    await signInPage(p, stateDir, `http://localhost:${port}`, "/");
    await p.goto(
      `http://localhost:${port}/signin?next=%2F%3Fsettings%3Dappearance`,
    );
    await p.waitForURL(
      (u) =>
        u.pathname === "/" && u.searchParams.get("settings") === "appearance",
    );
    expect(await signedIn(p)).toBe(true);
    await ctx.close();
  }, 60_000);
});

/** A page, and every /api answer of 421 or 401 after it loaded. */
async function quiet(
  url: string,
  status: number,
  extraHTTPHeaders?: Record<string, string>,
) {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 800 },
    ...(extraHTTPHeaders ? { extraHTTPHeaders } : {}),
  });
  const p = await ctx.newPage();
  const refused: string[] = [];
  let loaded = false;
  p.on("response", (r) => {
    const u = new URL(r.url());
    if (
      loaded &&
      u.pathname.startsWith("/api/") &&
      (r.status() === 421 || r.status() === 401)
    )
      refused.push(`${r.status()} ${u.pathname}`);
  });
  const nav = await p.goto(url);
  loaded = true;
  expect(nav?.status()).toBe(status);
  await p.waitForFunction(
    () => !!(window as unknown as { denShell?: unknown }).denShell,
  );
  await p.waitForSelector("#den-error-page h1");
  // A health poll interval's worth of quiet (5 s): nothing the shell
  // starts later may answer the refusal either.
  await p.waitForTimeout(6_000);
  const chip = (await p.textContent("#den-status"))?.trim();
  await ctx.close();
  return { refused, chip };
}

describe("refusal pages start no polls (no /api answers 421 or 401 after load)", () => {
  it("the 421 Wrong address page", async () => {
    if (skip()) return;
    // A name that reaches this server but isn't Den's (a rebinding site).
    const r = await quiet(`http://${REBOUND}:${port}/`, 421);
    expect(r.refused).toEqual([]);
    expect(r.chip).toBe("Status unknown");
  }, 60_000);

  it("the signed-out page beyond loopback (the edge hostname, for another machine)", async () => {
    if (skip()) return;
    const r = await quiet(`http://${EDGE}:${port}/`, 401, AWAY);
    expect(r.refused).toEqual([]);
    expect(r.chip).toBe("Status unknown");
  }, 60_000);

  it("the edge's signed-out page (another machine) names the command for its own origin; signing in there lets the page load", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({ extraHTTPHeaders: AWAY });
    const p = await ctx.newPage();
    await p.goto(`http://${EDGE}:${port}/`);
    await p.waitForSelector("#den-signin");
    expect(await p.textContent("#den-error-page h1")).toBe("Sign in to Den");
    // The command that runs on this server: `den` when it is this
    // distribution's on PATH, else the absolute path (cli-command.ts).
    expect(await p.textContent("#den-signin-cmd")).toMatch(
      new RegExp(
        `^(den|/\\S*/bin/den) web login --origin http://${EDGE.replace(/\./g, "\\.")}:${port}$`,
      ),
    );
    expect(await p.locator("#den-signin-local").count()).toBe(0);
    const r = await signInPage(p, stateDir, `http://${EDGE}:${port}`, "/");
    expect(r?.status()).toBe(200);
    expect(await p.locator("#den-error-page").count()).toBe(0);
    await ctx.close();
  }, 60_000);
});

/**
 * 0.4.45: a link to Den on another site (Hub's sidebar) lands signed in.
 * The session cookie is SameSite=Lax: a top-level click from another site
 * carries it. What that site sends on its own (a POST, a fetch) still
 * doesn't, and every write needs this page's CSRF token besides.
 */
describe("a link from another site", () => {
  it("signed in here, a click from another site's page lands signed in; its POST changes nothing", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({ extraHTTPHeaders: AWAY });
    const p = await ctx.newPage();
    const den = `http://${EDGE}:${port}`;
    const r = await signInPage(p, stateDir, den, "/");
    expect(r?.status()).toBe(200);
    expect(await signedIn(p)).toBe(true);
    // Another site: a link to Den, and a form that posts to it.
    await ctx.route("http://evil.test/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body:
          `<a id="go" href="${den}/services">Den</a>` +
          `<form id="f" method="post" action="${den}/api/session/logout"></form>`,
      }),
    );
    await p.goto("http://evil.test/");
    const [landed] = await Promise.all([
      p.waitForResponse((x) => x.url() === `${den}/services`),
      p.click("#go"),
    ]);
    // The click's own request carried the session: the page, not sign-in.
    expect(landed.status()).toBe(200);
    await p.waitForLoadState("domcontentloaded");
    expect(await p.locator("#den-signin").count()).toBe(0);
    expect(await signedIn(p)).toBe(true);
    // Its form's POST: refused, and the session stays.
    await p.goto("http://evil.test/");
    const posted = p.waitForResponse((x) =>
      x.url().endsWith("/api/session/logout"),
    );
    await p.evaluate(() =>
      (document.getElementById("f") as HTMLFormElement).submit(),
    );
    expect((await posted).status()).toBeGreaterThanOrEqual(400);
    await p.waitForURL((u) => u.pathname === "/api/session/logout");
    await p.goto(`${den}/services`);
    expect(await signedIn(p)).toBe(true);
    await ctx.close();
  }, 60_000);
});
