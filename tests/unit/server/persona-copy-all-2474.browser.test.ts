import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  bindActorSession,
  mintActorToken,
} from "../../../src/sign-in/actor-token.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
let browser: Browser | null = null;
let tmp = "";
let root = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;
let hub: http.Server;
let hubUrl = "";
const OWN = [
  ["helper", "Helper", "Help people."],
  ["release-notes", "Release notes", "Write release notes."],
  ["reviewer", "Reviewer", "Review in this Den."],
] as const;

const OWN_SKIPPED = "Release notes";
const kept = new Map<string, { name: string; body: string }>();
const failing = new Set<string>();
let held: Promise<void> = Promise.resolve();
const posted: string[] = [];

function fakeHub(req: http.IncomingMessage, res: http.ServerResponse): void {
  const u = new URL(req.url ?? "/", "http://x");
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (!u.pathname.startsWith("/api/personas")) return send(404, {});
  if (req.method === "POST") {
    let text = "";
    req.on("data", (d) => (text += String(d)));
    req.on(
      "end",
      () =>
        void held.then(() => {
          const p = JSON.parse(text) as {
            slug: string;
            name: string;
            body: string;
          };
          if (failing.has(p.slug)) return send(503, {});
          posted.push(p.slug);
          kept.set(p.slug, p);
          send(201, { id: `rec_${p.slug}` });
        }),
    );
    return;
  }
  const row = (slug: string) => ({
    id: `rec_${slug}`,
    slug,
    version: 1,
    name: kept.get(slug)!.name,
    visibility: "private",
    owner: "maya",
  });
  if (u.pathname === "/api/personas")
    return send(200, { personas: [...kept.keys()].map(row) });
  const slug = u.pathname.slice("/api/personas/".length);
  const one = kept.get(slug);
  return one
    ? send(200, { ...row(slug), body: one.body })
    : send(404, { code: "persona_not_found" });
}

const userYml = (linked: boolean) =>
  fs.writeFileSync(
    path.join(root, "config", "local", "user.yml"),
    'web:\n  github_client_id: ""\n' +
      (linked
        ? `hub:\n  url: ${hubUrl}\n  token: "file:${path.join(tmp, "token")}"\n`
        : ""),
  );

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2474b-")));
  root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  hub = http.createServer(fakeHub);
  await new Promise<void>((r) => hub.listen(0, "127.0.0.1", r));
  hubUrl = `http://127.0.0.1:${(hub.address() as AddressInfo).port}`;
  fs.writeFileSync(path.join(tmp, "token"), "hub-token\n", { mode: 0o600 });
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
  );
  userYml(true);
  fs.mkdirSync(path.join(stateDir, "hub"), { recursive: true });
  fs.writeFileSync(
    path.join(stateDir, "hub", "bound.json"),
    JSON.stringify({ url: hubUrl, origin: hubUrl, company: "acme", at: "" }),
  );
  fs.mkdirSync(path.join(stateDir, "personas"), { recursive: true });
  for (const [id, name, text] of OWN)
    fs.writeFileSync(
      path.join(stateDir, "personas", `${id}.md`),
      `---\nname: ${id}\ndisplay_name: ${name}\nrole: operator\ndescription: d\n---\n\n${text}\n`,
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
      hub?.close();
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
});

const base = () => `http://localhost:${port}`;
const at = (verb: string) => `[data-dn-action="agents.personas|${verb}"]`;
const DLG = "dialog#pe-copyall";
const item = (id: string) => `${DLG} [data-cpa-id="${id}"]`;
const press = (p: Page, value: string) =>
  p.click(`${DLG} button[value="${value}"]`);

function hubHolds(...rows: [string, string, string][]): void {
  kept.clear();
  failing.clear();
  posted.length = 0;
  for (const [slug, name, body] of rows) kept.set(slug, { name, body });
}

const start = () =>
  hubHolds(
    ["release-notes", "Release notes", "Write release notes."],
    ["reviewer", "Reviewer", "Hub's own review text."],
  );

async function shot(p: Page, name: string): Promise<void> {
  const dir = process.env.DEN2474_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await p.screenshot({ path: path.join(dir, `${name}.png`) });
}

const VIEWS = [
  ["laptop-light", 1280, 900, "light"],
  ["laptop-dark", 1280, 900, "dark"],
  ["phone-light", 390, 844, "light"],
  ["phone-dark", 390, 844, "dark"],
] as const;

async function pane(view: (typeof VIEWS)[number]): Promise<Page> {
  const [, width, height, colorScheme] = view;
  const ctx = await browser!.newContext({
    viewport: { width, height },
    colorScheme,
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await signInPage(p, stateDir, base());
  await p.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  await p.goto(`${base()}/?settings=agents`);
  await p.waitForSelector(at("copyall"), { timeout: 30_000 });
  await p.locator(at("copyall")).scrollIntoViewIfNeeded();
  return p;
}

async function oneRow(p: Page): Promise<void> {
  const tops = await p.$$eval('[data-toast="ok"] > *', (els) =>
    els.map((e) => {
      const b = e.getBoundingClientRect();
      return Math.round(b.top + b.height / 2);
    }),
  );
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
}

const toast = (p: Page, kind: string) =>
  p.waitForSelector(`[data-toast="${kind}"]`, { timeout: 30_000 });

describe("2474: Copy all to Hub on the Personas page", () => {
  it.each(VIEWS)(
    "%s: button, list, part failure, all copied, nothing to copy",
    async (...view) => {
      if (!browser) return;
      start();
      const p = await pane(view);
      const shotAs = (state: string) => shot(p, `${state}-${view[0]}`);
      const order = await p.$$eval(
        'dialog#dn-settings [data-dn-action^="agents.personas|"]',
        (els) =>
          els
            .map((e) =>
              (e as HTMLElement).dataset.dnAction!.replace(
                "agents.personas|",
                "",
              ),
            )
            .filter((v) => ["copyall", "hubnew", "new"].includes(v)),
      );
      expect(order).toEqual(["copyall", "hubnew", "new"]);
      expect(await p.getAttribute(at("new"), "class")).toMatch(/primary/);
      const gap = await p.$eval(at("new"), (b) => {
        const row = b.closest("[data-entry]")!.getBoundingClientRect();
        return Math.round(row.right - b.getBoundingClientRect().right);
      });
      expect(gap).toBeLessThanOrEqual(1);
      await shotAs("1-button");

      failing.add("helper");
      await p.click(at("copyall"));
      await p.waitForSelector(`${DLG}[data-cpa="list"]`);
      for (const [id, action] of [
        ["helper", "copy"],
        ["release-notes", "skip_match"],
        ["reviewer", "rename"],
      ])
        expect(await p.getAttribute(item(id), "data-cpa-action")).toBe(action);
      for (const [id, name] of OWN) {
        const line = (await p.textContent(item(id))) ?? "";
        expect([id, line.startsWith(`${name}:`)]).toEqual([id, true]);
      }
      expect(posted).toEqual([]);
      await shotAs("2-list");

      await press(p, "ok");
      await p.waitForSelector(`${DLG}[data-cpa="result"]`, { timeout: 30_000 });
      expect(await p.getAttribute(item("helper"), "data-cpa-outcome")).toBe(
        "hub_unreachable",
      );
      expect(await p.getAttribute(item("reviewer"), "data-cpa-outcome")).toBe(
        "renamed",
      );
      expect(
        await p.locator(`${item("reviewer")} a`).getAttribute("href"),
      ).toMatch(/^http/);
      expect(await p.locator(item("release-notes")).count()).toBe(0);
      await shotAs("5-part-failure");

      failing.clear();
      posted.length = 0;
      await press(p, "retry");
      await toast(p, "ok");
      await p.waitForSelector(DLG, { state: "detached" });
      expect(posted).toEqual(["helper"]);
      await oneRow(p);
      await shotAs("4-copied-one");

      await p.click(at("copyall"));
      await p.waitForSelector(
        '[data-toast="ok"]:not(:has([data-toast-btn="persona-see"]))',
      );
      expect(await p.locator(DLG).count()).toBe(0);
      await shotAs("6-nothing");
      await p.context().close();
    },
    120_000,
  );

  it.each(VIEWS)(
    "%s: all copied at once, one line",
    async (...view) => {
      if (!browser) return;
      start();
      const p = await pane(view);
      await p.click(at("copyall"));
      await p.waitForSelector(`${DLG}[data-cpa="list"]`);
      await press(p, "ok");
      await toast(p, "ok");
      expect(posted).toHaveLength(2);
      await oneRow(p);
      await shot(p, `4-copied-${view[0]}`);
      await p.context().close();
    },
    120_000,
  );

  it.each(VIEWS)(
    "%s: an agent's request waits in the bell, by name",
    async (...view) => {
      if (!browser) return;
      start();
      const dir = sessionPaths(stateDir).dir;
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "s-lead.json"),
        JSON.stringify({ pid: process.pid }),
      );
      const { token, key } = mintActorToken(stateDir, {
        agentId: "lead",
        workspace: "north",
        sessionName: "lead",
      });
      bindActorSession(stateDir, key, "s-lead");
      const r = await fetch(`${base()}/api/approvals`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "persona_copy_all", args: {} }),
      });
      expect(r.status).toBe(202);
      const held = ((await r.json()) as { id: string }).id;
      const [, width, height, colorScheme] = view;
      const ctx = await browser.newContext({
        viewport: { width, height },
        colorScheme,
        reducedMotion: "reduce",
      });
      const p = await ctx.newPage();
      await signInPage(p, stateDir, base());
      await p.locator("#den-ap-later").click({ timeout: 20_000 });
      await p.click("#den-bell");
      const card = p.locator(`[data-ap-row="${held}"]`);
      await card.waitFor({ timeout: 15_000 });
      const review = card.locator('[data-bell="review"]');
      if (await review.count()) await review.click();
      await card.filter({ hasText: OWN_SKIPPED }).waitFor();
      expect(posted).toEqual([]);
      await shot(p, `3-bell-${view[0]}`);
      await card.locator('[data-bell="deny"]').click();
      await card.locator('[data-bell="deny"]').waitFor({ state: "detached" });
      await p.context().close();
    },
    120_000,
  );

  it("two quick presses run once, with the button off while it runs", async () => {
    if (!browser) return;
    start();
    const p = await pane(VIEWS[0]);
    const asked: string[] = [];
    p.on("request", (r) => {
      if (r.url().includes("/personas/copy-all")) asked.push(r.method());
    });
    let release = () => {};
    held = new Promise((r) => (release = r));
    await p.$eval(at("copyall"), (b) => {
      (b as HTMLButtonElement).click();
      (b as HTMLButtonElement).click();
    });
    await p.waitForSelector(`${DLG}[data-cpa="list"]`);
    await press(p, "ok");
    await p.waitForSelector(`${at("copyall")}:disabled`);
    release();
    await toast(p, "ok");
    await p.waitForSelector(`${at("copyall")}:not(:disabled)`);
    expect(asked).toEqual(["GET", "POST"]);
    expect(posted).toHaveLength(2);
    await p.context().close();
  }, 120_000);

  it("Cancel writes nothing", async () => {
    if (!browser) return;
    start();
    const p = await pane(VIEWS[0]);
    await p.click(at("copyall"));
    await p.waitForSelector(`${DLG}[data-cpa="list"]`);
    await press(p, "cancel");
    await p.waitForSelector(DLG, { state: "detached" });
    expect(posted).toEqual([]);
    await p.context().close();
  }, 60_000);
});
