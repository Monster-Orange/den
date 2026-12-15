import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, BrowserContext, Page } from "playwright";
import { cliPrefix, sshMachineName } from "../../../src/shared/cli-command.js";
import { cliAuthHeaders } from "../../../src/sign-in/web-secret.js";
import { signInPage } from "./helpers/signed-in.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { enText } from "./helpers/en-catalog.js";

const ENGINE = path.resolve(__dirname, "../../..");
const EDGE = "den.acme.localhost";
const SHORT = os.hostname().split(".")[0];
const USER = os.userInfo().username;
const SHOTS = process.env.DEN_SEC2_SHOTS ?? "";
const CODE_RE = /^[0-9A-Z]{3}-[0-9A-Z]{3}$/;
let browser: Browser | null = null;
let tmp = "";
let root = "";
let stateDir = "";
let port = 0;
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
    fs.mkdtempSync(path.join(os.tmpdir(), "den-sec2a-pair-ui-")),
  );
  root = path.join(tmp, "dist");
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
  fs.writeFileSync(
    path.join(root, "config", "local", "user.yml"),
    'web:\n  github_client_id: ""\n',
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
const prefix = () =>
  cliPrefix("den", root, ENGINE, { pathEnv: process.env.PATH ?? "" });

async function edgePage(
  before?: (p: Page) => Promise<void>,
  userAgent?: string,
): Promise<{ ctx: BrowserContext; p: Page; code: string }> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 1000 },
    ...(userAgent ? { userAgent } : {}),
  });
  const p = await ctx.newPage();
  if (before) await before(p);
  const r = await p.goto(`http://${EDGE}:${port}/settings?x=1`);
  expect(r?.status()).toBe(401);
  await p.waitForSelector("#den-pair-start, #den-pair-code");
  if (await p.$("#den-pair-start")) await p.click("#den-pair-start");
  await p.waitForSelector("#den-pair-code");
  expect(await p.isVisible("#den-pair-browser")).toBe(true);
  const code = (await p.textContent("#den-pair-code"))?.trim() ?? "";
  expect(CODE_RE.test(code)).toBe(true);
  return { ctx, p, code };
}

async function asCli(p: string, body: unknown): Promise<number> {
  const r = await fetch(`http://localhost:${port}${p}`, {
    method: "POST",
    headers: {
      ...cliAuthHeaders(stateDir),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return r.status;
}

const signedIn = (p: Page) =>
  p.evaluate(async () => {
    const r = await fetch("/api/session", { cache: "no-store" });
    return ((await r.json()) as { signedIn?: boolean }).signedIn === true;
  });

async function claimIn(page: Page): Promise<void> {
  await signInPage(page, stateDir, `http://localhost:${port}`);
  await page.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  if (new URL(page.url()).hash !== "")
    throw new Error("the approval key stayed in the address bar");
}

describe("the signed-out page through the edge, with an empty GitHub client id", () => {
  it("has no GitHub button; shows a code; every command names the machine it runs on", async () => {
    if (skip()) return;
    const { ctx, p } = await edgePage();
    expect(await p.locator("#den-gh-start").count()).toBe(0);
    expect(await p.locator("#den-gh").count()).toBe(0);
    expect((await p.textContent("#den-error-page h1"))?.trim()).toBe(
      "Sign in to Den",
    );
    expect((await p.textContent("#den-pair-title"))?.trim()).toBe(
      enText("err.signin.approve"),
    );
    expect(await p.textContent("#den-signin-where")).toBe(
      `You're opening Den from another computer. Den runs on ${SHORT}, so it needs to know this is you.`,
    );
    expect(await p.locator("#den-pair-cmd, #den-pair-ssh").count()).toBe(0);
    expect(await p.textContent("#den-pair")).not.toMatch(/web approve/);
    await p.click("#den-signin-other > summary");
    const lines = await p.$$eval(".den-cmd", (els) =>
      els.map((el) => ({
        id: el.querySelector("pre")?.id,
        cmd: el.querySelector("pre")?.textContent ?? "",
        says: el.previousElementSibling?.textContent ?? "",
        copy: !!el.querySelector("button[data-copy-for]"),
      })),
    );
    expect(lines.map((l) => l.id).sort()).toEqual(
      ["den-signin-cmd", "den-signin-ssh"].sort(),
    );
    for (const l of lines) {
      expect([l.id, l.copy, l.says.includes(SHORT)]).toEqual([
        l.id,
        true,
        true,
      ]);
      const remote = l.id?.endsWith("-ssh")
        ? (/'(.*)'$/.exec(l.cmd)?.[1] ?? "")
        : l.cmd;
      expect([l.id, remote.startsWith(`${prefix()} web `)]).toEqual([
        l.id,
        true,
      ]);
    }
    expect(
      lines
        .find((l) => l.id === "den-signin-ssh")
        ?.cmd.startsWith(`ssh ${USER}@${sshMachineName(os.hostname())} '`),
    ).toBe(true);
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      await p.screenshot({
        path: path.join(SHOTS, "signed-out-pair.png"),
        fullPage: true,
      });
    }
    await ctx.close();
  }, 90_000);

  it("a copy button says Copied", async () => {
    if (skip()) return;
    const { ctx, p } = await edgePage();
    await p.click("#den-signin-other > summary");
    const btn = p.locator('button[data-copy-for="den-signin-cmd"]');
    expect((await btn.textContent())?.trim()).toBe("");
    await btn.click();
    await p.waitForFunction(
      () =>
        document.querySelector(
          'button[data-copy-for="den-signin-cmd"] .den-copied',
        )?.textContent === "Copied",
    );
    await ctx.close();
  }, 90_000);

  it("approval from a signed-in browser signs the page in by itself, onto the page it asked for; the CLI's bearer can't approve", async () => {
    if (skip()) return;
    const { ctx, p, code } = await edgePage();
    expect(await asCli("/api/web/approve", { code })).toBe(403);
    const local = await browser!.newContext();
    const s = await local.newPage();
    await claimIn(s);
    const ok = await s.evaluate(async (c) => {
      const sess = (await (
        await fetch("/api/session", { cache: "no-store" })
      ).json()) as { csrf?: string };
      const r = await fetch("/api/web/approve", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-den-csrf": String(sess.csrf ?? ""),
          "x-den-approve-key": localStorage.getItem("den.approveKey") ?? "",
        },
        body: JSON.stringify({ code: c }),
      });
      return r.status;
    }, code);
    expect(ok).toBe(200);
    await local.close();
    await p.waitForFunction(
      () => !document.querySelector("#den-signin"),
      null,
      {
        timeout: 20_000,
      },
    );
    expect(new URL(p.url()).pathname + new URL(p.url()).search).toBe(
      "/?settings=general&x=1",
    );
    expect(await signedIn(p)).toBe(true);
    await ctx.close();
  }, 90_000);

  it("Approve in Settings › Access › Waiting devices on localhost signs it in too", async () => {
    if (skip()) return;
    const { ctx, p, code } = await edgePage();
    const local = await browser!.newContext({
      viewport: { width: 1280, height: 1000 },
    });
    const s = await local.newPage();
    await claimIn(s);
    await s.goto(`http://localhost:${port}/settings#access`);
    await s.waitForFunction(() =>
      Object.keys(localStorage).some((k) => k.endsWith("-changelog-seen")),
    );
    expect(await s.$("#cl-overlay.open")).toBeNull();
    const ref = await p.evaluate(
      () => sessionStorage.getItem("den-pair-mine") ?? "",
    );
    expect(ref).not.toBe("");
    const pane = s.locator("#dn-settings");
    const row = pane.locator(`[data-ref="${ref}"]`);
    await row.waitFor({ state: "visible" });
    expect(await row.textContent()).toMatch(/Chrome on \w+/);
    expect(await row.textContent()).not.toContain(code);
    const form = pane.locator(`form:has(input[name="ref"][value="${ref}"])`);
    const approvals: string[] = [];
    s.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/api/web/approve"))
        approvals.push(r.postData() ?? "");
    });
    const submit = () =>
      form.evaluate((f: HTMLFormElement) =>
        f.requestSubmit(f.querySelector<HTMLButtonElement>('[type="submit"]')),
      );
    await submit();
    await s.waitForFunction(
      (sel) => {
        const i = document.querySelector<HTMLInputElement>(sel);
        return !!i && !i.validity.valid;
      },
      `#dn-settings form:has(input[name="ref"][value="${ref}"]) input[name="code"]`,
    );
    expect(approvals).toEqual([]);
    expect(await signedIn(p)).toBe(false);
    await form
      .locator('input[name="code"]')
      .evaluate((el: HTMLInputElement, v: string) => {
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }, code.toLowerCase());
    const sent = s.waitForRequest(
      (r) => r.method() === "POST" && r.url().endsWith("/api/web/approve"),
    );
    await submit();
    await sent;
    expect(approvals).toHaveLength(1);
    await p.waitForFunction(
      () => !document.querySelector("#den-signin"),
      null,
      {
        timeout: 20_000,
      },
    );
    expect(await signedIn(p)).toBe(true);
    await local.close();
    await ctx.close();
  }, 90_000);

  it("the countdown runs out at 10 minutes (a fake clock): the code expired, and Get a new code gives another", async () => {
    if (skip()) return;
    const { ctx, p, code } = await edgePage((pg) => pg.clock.install());
    await p.waitForFunction(() =>
      /^(10:00|9:\d\d)$/.test(
        document.querySelector("#den-pair-left")?.textContent ?? "",
      ),
    );
    expect(await p.textContent("#den-pair-status")).toMatch(
      /^Waiting for approval… (10:00|9:\d\d)$/,
    );
    await p.clock.fastForward("05:00");
    expect(await p.textContent("#den-pair-left")).toMatch(/^[45]:\d\d$/);
    await p.clock.fastForward("05:01");
    await p.waitForSelector("#den-pair-ended");
    expect((await p.textContent("#den-pair-ended"))?.trim()).toBe(
      enText("err.signin.codeExpired"),
    );
    expect(await p.locator("#den-pair-cmd").count()).toBe(0);
    await p.click("#den-pair-new");
    await p.waitForSelector("#den-pair-code");
    const next = (await p.textContent("#den-pair-code"))?.trim();
    expect([!!next, next === code]).toEqual([true, false]);
    await ctx.close();
  }, 90_000);
});
