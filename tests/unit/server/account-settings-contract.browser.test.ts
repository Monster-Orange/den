import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { writeWebOwner } from "../../../src/sign-in/web-owner.js";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { expectSettingsContract } from "../../../packages/den-ui/src/settings-contract.js";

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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-acctc-")));
  const root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "home", ".den");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(path.join(root, "config", "den.yml"), "environments: [local]\n");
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

const base = () => `http://localhost:${port}`;

const openAccount = async (p: Page) => {
  await p.goto(`${base()}/?account=profile`);
  await p.waitForSelector("dialog#dn-account[open]", { timeout: 15_000 });
};

const customRows = async (p: Page, panes: string[]) => {
  await p.setViewportSize({ width: 1280, height: 860 });
  const out: string[] = [];
  for (const pane of panes) {
    await p.goto(`${base()}/?account=${pane}`);
    const shown = `dialog#dn-account[open] section[data-pane="${pane}"]:not([hidden])`;
    await p.waitForSelector(shown, { timeout: 15_000 });
    await p.waitForFunction((sel) => !document.querySelector(`${sel} [aria-busy], ${sel} [data-dn-load], ${sel} [data-dn-lazy]`), shown);
    const ids = await p.$$eval(`${shown} [data-acct-custom]`, (els) =>
      els.map((e) => (e as HTMLElement).dataset.acctCustom ?? ""),
    );
    out.push(...ids.map((id) => `${pane}/${id}`));
  }
  return out;
};

describe.each(BROWSERS)("the Account pop-up keeps the settings contract, in %s", (b) => {
  it("every pane is kit rows at 1280 and 390, signed in", async () => {
    if (!browsers.chromium || !browsers.webkit) return;
    const ctx = await browsers[b]!.newContext({ viewport: { width: 1280, height: 900 } });
    await signIn(ctx, stateDir, base());
    const p = await ctx.newPage();
    const r = await expectSettingsContract(p as never, {
      open: openAccount as never,
      widths: [1280, 390],
      allowBodyPanes: [],
    });
    expect(r.bodyPanes).toEqual([]);
    expect(await customRows(p, r.visited)).toEqual([]);
    expect(r.visited).toEqual(
      expect.arrayContaining(["profile", "alerts", "appearance", "editor", "navigation", "graph", "agents"]),
    );
    await ctx.close();
  }, 180_000);
});
