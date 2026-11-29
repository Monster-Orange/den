import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, BrowserContext, Page } from "playwright";
import { startDenServer } from "../../child-servers.js";
import { signIn, signedIn } from "./helpers/signed-in.js";
import { signInUrl } from "./helpers/den-auth.js";
import { EDGE_PROOF, writeTestEdgeProof } from "./helpers/edge-proof.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
const edgeProofDir = (d: string) => (writeTestEdgeProof(d), d);

const ENGINE = path.resolve(__dirname, "../../..");
const EDGE = "den.acme.localhost";
const SHORT = os.hostname().split(".")[0];
const AWAY = { "x-forwarded-for": "203.0.113.7", ...EDGE_PROOF };
let browser: Browser | null = null;
let tmp = "";
let stateDir = "";
let port = 0;
let latest = "";
let server: ChildProcess;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium, {
      args: [`--host-resolver-rules=MAP ${EDGE} 127.0.0.1`],
    });
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-sec2a-id-")),
  );
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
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
        DEN_EDGE_DIR: edgeProofDir(path.join(tmp, "edge-state")),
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
  latest =
    (
      (await (
        await fetch(`http://localhost:${port}/api/changelog`)
      ).json()) as { version: string }[]
    )[0]?.version ?? "";
  expect(latest).not.toBe("");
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
const chip = (p: Page) =>
  p.waitForSelector("#den-ident").then(async () => ({
    text: (await p.textContent("#den-ident .den-lbl"))?.trim(),
    kind: await p.getAttribute("#den-ident", "data-ident"),
    href: await p.getAttribute("#den-ident", "href"),
  }));
async function whatsNewStaysShut(p: Page): Promise<void> {
  expect(
    await p.evaluate(() => localStorage.getItem("den-changelog-seen")),
  ).toBe(latest);
  expect(await p.$("#cl-overlay.open")).toBeNull();
}
async function seeWhatsNew(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript((v) => {
    try {
      localStorage.setItem("den-changelog-seen", v);
    } catch {
      /* empty */
    }
  }, latest);
}

describe("the identity chip", () => {
  it("on localhost: Local, opening Settings › Access, with the rail's own item metrics; no toast", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 900 },
    });
    await signIn(ctx, stateDir, `http://localhost:${port}`);
    const p = await ctx.newPage();
    await p.goto(`http://localhost:${port}/`);
    expect(await chip(p)).toEqual({
      text: "Local",
      kind: "local",
      href: "/settings#access",
    });
    expect(await p.locator(".den-toast").count()).toBe(0);
    const box = await p.evaluate(() => {
      const m = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          h: Math.round(r.height),
          x: Math.round(r.left),
          w: Math.round(r.width),
          font: cs.font,
          pad: cs.padding,
        };
      };
      return {
        chip: m(document.querySelector("#den-ident")),
        settings: m(document.querySelector('.den-ni[data-nav="settings"]')),
      };
    });
    expect(box.chip).toEqual(box.settings);
    await ctx.close();
  }, 60_000);

  it("a one-time link from another machine, approved from a signed-in browser, no GitHub identity known: the kit's Local, never device words; a toast the first time only; Linked devices marks This device", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 900 },
      extraHTTPHeaders: AWAY,
    });
    await seeWhatsNew(ctx);
    await ctx.addInitScript(() => {
      const seen: string[] = [];
      (window as unknown as { __toasts: string[] }).__toasts = seen;
      new MutationObserver((ms) => {
        for (const m of ms)
          for (const n of m.addedNodes) {
            const el = n instanceof Element ? n : null;
            const t = el?.matches('[role="status"]')
              ? el
              : el?.querySelector('[role="status"]');
            const text = t?.textContent?.trim();
            if (text) seen.push(text);
          }
      }).observe(document, { childList: true, subtree: true });
    });
    const p = await ctx.newPage();
    const origin = `http://${EDGE}:${port}`;
    // Issue 819: the link opens the pairing screen; a person's signed-in
    // browser approves its code; the page signs itself in and goes on.
    const r = await p.goto(signInUrl(stateDir, origin, "/?account=devices"));
    expect(r?.status()).toBe(401);
    await p.waitForSelector("#den-pair-code");
    const code = ((await p.textContent("#den-pair-code")) ?? "").trim();
    await ctx.addInitScript(() => {
      void fetch("/api/session", {
        cache: "no-store",
        headers: { "x-test-first": "1" },
      }).catch(() => {});
    });
    let firstDone: Promise<void> = Promise.resolve();
    await ctx.route(
      (u) => u.pathname === "/api/session",
      async (route) => {
        if (route.request().headers()["x-test-first"]) {
          let done!: () => void;
          firstDone = new Promise((r) => (done = r));
          const res = await route.fetch();
          await route.fulfill({ response: res });
          done();
          return;
        }
        await new Promise((r) => setTimeout(r, 50));
        await firstDone;
        await route.continue();
      },
    );
    const me = await signedIn(stateDir, `http://localhost:${port}`);
    const ok = await fetch(`http://localhost:${port}/api/web/approve`, {
      method: "POST",
      headers: {
        ...me.headers,
        "x-den-approve-key": me.approveKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({ code }),
    });
    expect(ok.status).toBe(200);
    // It goes on to the link's next, not back to the spent link.
    await p.waitForURL(
      (u) => u.pathname === "/" && u.searchParams.get("account") === "devices",
      { timeout: 20_000 },
    );
    // The first load after the sign-in: the toast, once.
    // Read the toast's text in the same step that sees it: a toast can
    // close between a wait and a later read.
    const toast = await p.waitForFunction(
      () =>
        (window as unknown as { __toasts?: string[] }).__toasts?.find((t) =>
          t.includes("signed in"),
        ) ?? null,
    );
    expect(await toast.jsonValue()).toBe(
      `This device is signed in to Den on ${SHORT}`,
    );
    expect(await chip(p)).toEqual({
      text: "Local",
      kind: "device",
      href: "/settings#access",
    });
    await whatsNewStaysShut(p);
    const row = p.locator(".set-device").filter({ hasText: "This device" });
    await row.waitFor();
    expect(await row.count()).toBe(1);
    expect((await row.textContent())?.replace(/\s+/g, " ")).toMatch(
      /Chrome on \w+ · This device.*approved with a code · created just now · from 203\.0\.113\.7 \(Chrome on \w+\) · last seen just now.*Revoke/,
    );
    await p.reload();
    expect((await chip(p)).kind).toBe("device");
    expect(await p.locator(".den-toast").count()).toBe(0);
    expect(
      await p.evaluate(
        () => (window as unknown as { __toasts?: string[] }).__toasts ?? [],
      ),
    ).not.toContainEqual(expect.stringContaining("signed in"));
    await ctx.close();
  }, 60_000);
});
