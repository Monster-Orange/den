import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as https from "https";
import { execFileSync } from "child_process";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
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
let down = false;
let next = false;

const sha = (b: string) => createHash("sha256").update(b).digest("hex");
const HASH = "a".repeat(64);
const SKILLS = [
  { name: "deploy-check", v: 2, add: "checklist.md" },
  { name: "lint-rules", v: 1, add: "scripts/lint.sh", code: true },
  {
    name: "release-notes",
    v: 4,
    add: "scripts/notes.sh",
    code: true,
    unapproved: true,
  },
];

let slow = false;
let odd = false;
const offers = () =>
  (odd
    ? [{ name: "lint-rules", v: 1, add: "LICENSE", code: true }]
    : SKILLS
  ).map((s) => {
    const version = next ? s.v + 1 : s.v;
    const files: Record<string, string> = {
      "SKILL.md": `${s.name} ${version}\n`,
      ...(next ? { [s.add]: `${s.name} new\n` } : {}),
    };
    const code = !!s.code;
    return { s, version, files, code };
  });

function fakeHub(req: http.IncomingMessage, res: http.ServerResponse): void {
  const u = new URL(req.url ?? "/", "http://x");
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (u.pathname === "/api/personas") return send(200, { personas: [] });
  if (u.pathname === "/connect/whoami")
    return send(200, { role: "owner", company: { slug: "acme" } });
  if (!u.pathname.startsWith("/api/skills")) return send(404, {});
  if (down) return send(503, {});
  if (slow && u.pathname === "/api/skills")
    return void setTimeout(() => ((slow = false), fakeHub(req, res)), 4000);
  if (u.pathname.startsWith("/api/skills/files/")) {
    const body = offers()
      .flatMap((o) => Object.values(o.files))
      .find((b) => u.pathname.endsWith(sha(b)));
    res.writeHead(body ? 200 : 404);
    return void res.end(body ?? "");
  }
  send(200, {
    skills: offers().map(({ s, version, files, code }) => ({
      skill: `acme:${s.name}`,
      version,
      hasCode: code && (next || !s.unapproved),
      codeHash: code ? HASH : null,
      codeApproved: code && !(next && s.unapproved) ? HASH : null,
      url: `${hubUrl}/acme/skills/${s.name}`,
      from: [{ kind: "company" }],
      files: Object.entries(files).map(([p, body]) => ({
        path: p,
        sha256: sha(body),
        bytes: body.length,
        code: p.endsWith(".sh"),
      })),
    })),
  });
}

const userYml = (ask: boolean) =>
  fs.writeFileSync(
    path.join(root, "config", "local", "user.yml"),
    'web:\n  github_client_id: ""\n' +
      `hub:\n  url: ${hubUrl}\n  token: "file:${path.join(tmp, "token")}"\n` +
      (ask ? "  new_text_versions: ask\n" : ""),
  );

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2788w-")));
  root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  const cert = path.join(tmp, "hub.pem");
  const key = path.join(tmp, "hub.key");
  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1"],
      ...["-keyout", key, "-out", cert, "-subj", "/CN=127.0.0.1"],
      ...["-addext", "subjectAltName=IP:127.0.0.1"],
    ],
    { stdio: "ignore", timeout: 30_000 },
  );
  hub = https.createServer(
    { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
    fakeHub,
  );
  await new Promise<void>((r) => hub.listen(0, "127.0.0.1", r));
  hubUrl = `https://127.0.0.1:${(hub.address() as AddressInfo).port}`;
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
        DEN_GATE_DIR: path.join(tmp, "gate"),
        NODE_EXTRA_CA_CERTS: cert,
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
const DIALOG = "dialog#dn-settings";
const ROW = "agents.hub_skill_waits";
const waits = `${DIALOG} [data-skill-wait]`;
const act = (verb: string) => `${DIALOG} [data-dn-action="${ROW}|${verb}"]`;

async function open(width: number, scheme: "light" | "dark"): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    colorScheme: scheme,
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("pageerror", e.message));
  p.on("response", (r) => {
    if (r.status() >= 400) console.log("http", r.status(), r.url());
  });
  await signInPage(p, stateDir, base());
  await p.waitForFunction(
    () => localStorage.getItem("den.approveKey")?.length === 43,
  );
  await p.goto(`${base()}/?settings=agents.hub_skill_waits`);
  await p.waitForSelector(DIALOG, { timeout: 30_000 });
  return p;
}

async function shot(p: Page, name: string): Promise<void> {
  const dir = process.env.DEN2788_SHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await p.screenshot({ path: path.join(dir, `${name}.png`) });
}

const heights = (p: Page) =>
  p.$$eval(`${waits} button, ${waits} a`, (els) =>
    els.map((e) => Math.round(e.getBoundingClientRect().height)),
  );

describe("2788: Settings, Skill versions waiting, in a browser", () => {
  it.each<[number, "light" | "dark"]>([
    [1280, "light"],
    [1280, "dark"],
    [390, "light"],
    [390, "dark"],
  ])(
    "list, both cards, after Allow, Hub down, empty (%i px %s)",
    async (width, scheme) => {
      if (!browser) return;
      const name = `${width}-${scheme}`;
      fs.rmSync(path.join(stateDir, "hub-skills"), {
        recursive: true,
        force: true,
      });
      [down, next] = [false, false];
      userYml(true);
      const p = await open(width, scheme);
      await p.waitForSelector(`${DIALOG} [data-entry="${ROW}"]`);
      next = true;
      slow = true;
      const answered = p.waitForResponse(
        (r) => new URL(r.url()).pathname === "/api/hub/skills/waiting",
        { timeout: 60_000 },
      );
      await p.reload();
      const loading = p.locator(
        `${DIALOG} [data-entry="${ROW}"][data-dn-row="action"]`,
      );
      await loading.waitFor({ timeout: 30_000 });
      await loading.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await shot(p, `loading-${name}`);
      expect((await (await answered).json()).admin).toBe(true);
      await p.waitForFunction(
        (s) => document.querySelectorAll(s).length === 3,
        waits,
        { timeout: 60_000 },
      );
      await p
        .locator(`${DIALOG} [data-entry="${ROW}"]`)
        .evaluate((e) => e.scrollIntoView({ block: "start" }));
      await shot(p, `list-${name}`);
      expect(
        await p.$$eval(waits, (els) =>
          els.map((e) => e.getAttribute("data-skill-wait")),
        ),
      ).toEqual(["allow", "allow", "hub"]);
      if (width < 600) {
        expect((await heights(p)).filter((h) => h < 44)).toEqual([]);
        expect(
          await p.$$eval(waits, (els) =>
            els.every(
              (e) =>
                e.lastElementChild!.getBoundingClientRect().top >=
                e.firstElementChild!.getBoundingClientRect().bottom,
            ),
          ),
        ).toBe(true);
      }
      await p.click(act("allow|acme:deploy-check"));
      await p.waitForSelector("#den-ap-deny", { timeout: 15_000 });
      await p.click("#den-ap-deny");
      await p.waitForSelector("#den-ap-allow", {
        state: "hidden",
        timeout: 15_000,
      });
      await p.goto(`${base()}/?settings=agents.hub_skill_waits`);
      await p.waitForFunction(
        (s) => document.querySelectorAll(s).length === 3,
        waits,
        { timeout: 30_000 },
      );

      for (const skill of ["deploy-check", "lint-rules"]) {
        await p.click(act(`allow|acme:${skill}`));
        await p.waitForSelector("#den-ap-allow", { timeout: 15_000 });
        await p.waitForSelector("#den-ap-det p");
        for (const [sel, seen] of [
          ["#den-ap-det", true],
          ["#den-ap-review", false],
          ["#den-ap-who", false],
          ["#den-ap-what", false],
          ["#den-ap-why", false],
          ["#den-ap-next", false],
        ] as const)
          await expect(p.locator(sel).isVisible()).resolves.toBe(seen);
        await expect(
          p.locator("#den-ap-det a").getAttribute("href"),
        ).resolves.toBe(`${hubUrl}/acme/skills/${skill}`);
        await expect(p.locator("#den-ap-det code").count()).resolves.toBe(2);
        await shot(p, `card-${skill}-${name}`);
        if (skill === "deploy-check") {
          await p.evaluate("window.denOwnAsks = {}");
          await p.waitForSelector("#den-ap-who", { timeout: 15_000 });
          await expect(p.locator("#den-ap-what").isVisible()).resolves.toBe(
            true,
          );
        }
        await p.click("#den-ap-allow");
        await p.waitForSelector(act(`allow|acme:${skill}`), {
          state: "detached",
          timeout: 30_000,
        });
        await shot(p, `after-allow-${skill}-${name}`);
        await p.goto(`${base()}/?settings=agents.hub_skill_waits`);
        await p.waitForSelector(waits, { timeout: 30_000 }).catch(async (e) => {
          await shot(p, `debug-${name}`);
          console.log("debug", await p.locator(DIALOG).innerText());
          throw e;
        });
      }

      down = true;
      await p.reload();
      await p.waitForSelector(act("retry"), { timeout: 30_000 });
      await p.locator(act("retry")).scrollIntoViewIfNeeded();
      await shot(p, `hub-down-${name}`);
      expect(await p.locator(waits).count()).toBe(1);

      down = false;
      userYml(false);
      next = false;
      fs.rmSync(path.join(stateDir, "hub-skills"), {
        recursive: true,
        force: true,
      });
      await p.reload();
      await p
        .locator(`${DIALOG} [data-entry="${ROW}"][data-dn-row="list"]`)
        .waitFor({ timeout: 30_000 });
      next = true;
      await p.reload();
      await p.waitForFunction(
        (s) => document.querySelectorAll(s).length === 1,
        waits,
        { timeout: 60_000 },
      );
      await p
        .locator(`${DIALOG} [data-entry="${ROW}"]`)
        .evaluate((e) => e.scrollIntoView({ block: "center" }));
      await shot(p, `default-waiting-${name}`);
      next = false;
      fs.rmSync(path.join(stateDir, "hub-skills"), {
        recursive: true,
        force: true,
      });
      await p.reload();
      const list = p.locator(
        `${DIALOG} [data-entry="${ROW}"][data-dn-row="list"]`,
      );
      await list.waitFor({ timeout: 30_000 });
      await list.scrollIntoViewIfNeeded();
      await expect(p.locator(waits).count()).resolves.toBe(0);
      await shot(p, `empty-${name}`);
      await p.context().close();
    },
    180_000,
  );

  it.each<[number, "light" | "dark"]>([
    [1280, "light"],
    [1280, "dark"],
    [390, "light"],
    [390, "dark"],
  ])(
    "a version Hub's approval misses a file of: no Allow, only the reason (%i px %s)",
    async (width, scheme) => {
      if (!browser) return;
      fs.rmSync(path.join(stateDir, "hub-skills"), {
        recursive: true,
        force: true,
      });
      [down, next, odd] = [false, false, true];
      userYml(false);
      const p = await open(width, scheme);
      await p
        .locator(`${DIALOG} [data-entry="${ROW}"][data-dn-row="list"]`)
        .waitFor({ timeout: 30_000 });
      next = true;
      await p.reload();
      const row = p.locator(`${waits}[data-skill-wait="uncovered"]`);
      await row.waitFor({ timeout: 60_000 });
      await row.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await shot(p, `uncovered-${width}-${scheme}`);
      await expect(row.locator("code").count()).resolves.toBe(0);
      await expect(
        p.locator(act("allow|acme:lint-rules")).count(),
      ).resolves.toBe(0);
      odd = false;
      await p.context().close();
    },
    120_000,
  );
});
