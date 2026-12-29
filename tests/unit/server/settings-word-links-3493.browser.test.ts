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

const ENGINE = path.resolve(__dirname, "../../..");
const BROWSERS = ["chromium", "webkit"] as const;

type Place =
  | { pane: string; row?: string }
  | { search: string; hits: string[] };

const HANDED_OUT: Record<string, Place> = {
  "/settings#hub": { pane: "hub" },
  "/settings#cli.op_token": { pane: "secrets", row: "cli.op_token" },
  "/settings#cli.github_token": { pane: "secrets", row: "cli.github_token" },
  "/settings#access.local_reads_need_proof": {
    pane: "general",
    row: "access.local_reads_need_proof",
  },
  "/settings?q=agents.max_concurrent": {
    pane: "agents",
    row: "agents.max_concurrent",
  },
  "/settings?q=web.url": { pane: "general", row: "server.address" },
};

const TYPED: Record<string, Place> = {
  "/settings#agents.max_concurrent": {
    pane: "agents",
    row: "agents.max_concurrent",
  },
  "/settings?q=web.local_reads": {
    pane: "general",
    row: "access.local_reads_need_proof",
  },
  "/settings?q=personas": { search: "personas", hits: [] },
  "/settings?q=1password": { search: "1password", hits: ["cli.op_token"] },
  "/settings?q=github": { search: "github", hits: ["cli.github_token"] },
  "/settings?q=hub": { search: "hub", hits: [] },
  "/settings?q=zzqx": { search: "zzqx", hits: [] },
};

function handedOut(): string[] {
  const doctor = path.join(ENGINE, "src", "doctor");
  const files = [
    ...fs.readdirSync(doctor).map((f) => path.join(doctor, f)),
    path.join(ENGINE, "src", "ui", "server", "known-refusals.ts"),
    path.join(
      ENGINE,
      "src",
      "shared",
      "agents",
      "guardrails",
      "instructions.md",
    ),
  ];
  const found = files.flatMap(
    (f) => fs.readFileSync(f, "utf8").match(/\/settings[?#][\w=.|-]*\w/g) ?? [],
  );
  return [...new Set(found)].sort();
}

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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-words-")));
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

async function open(b: (typeof BROWSERS)[number], width: number, at = "/") {
  const ctx = await browsers[b]!.newContext({
    viewport: { width, height: width > 600 ? 900 : 760 },
  });
  await signIn(ctx, stateDir, base());
  const p = await ctx.newPage();
  await p.goto(base() + at);

  return { ctx, p };
}

async function landed(p: Page) {
  await p.waitForSelector("dialog#dn-settings[open]", { timeout: 20_000 });
  return p.evaluate(() => {
    const d = document.querySelector("dialog#dn-settings") as HTMLElement;
    return {
      pane: d.dataset.dnCurrent ?? null,
      search: (
        d.querySelector('[role="search"] input') as HTMLInputElement | null
      )?.value,
      hits: [...d.querySelectorAll<HTMLElement>("a[data-entry]")].map(
        (h) => h.dataset.entry,
      ),
      empty: d.querySelectorAll("[data-dn-none]:not([hidden])").length,
    };
  });
}

async function check(b: (typeof BROWSERS)[number], at: string, want: Place) {
  const { ctx, p } = await open(b, 1280, at);
  try {
    if ("row" in want && want.row)
      await p.waitForSelector(
        ["=", "^="]
          .map(
            (op) =>
              `dialog#dn-settings[open] section[data-pane="${want.pane}"] [data-entry${op}"${want.row}${op === "=" ? "" : "."}"]`,
          )
          .join(", "),
        { state: "visible", timeout: 20_000 },
      );
    if ("search" in want)
      await p.waitForFunction(
        (q) =>
          document.querySelector<HTMLInputElement>(
            'dialog#dn-settings[open] [role="search"] input',
          )?.value === q,
        want.search,
        { timeout: 20_000 },
      );
    const got = await landed(p);
    if ("pane" in want) {
      expect({ at, pane: got.pane }).toEqual({ at, pane: want.pane });
      expect({ at, search: got.search }).toEqual({ at, search: "" });
    } else {
      expect({ at, search: got.search }).toEqual({ at, search: want.search });
      expect(got.hits.map((h) => h?.replace(/\.form$/, ""))).toEqual(
        expect.arrayContaining(want.hits),
      );
      if (want.search === "zzqx") expect(got.empty).toBeGreaterThan(0);
      expect(new URL(p.url()).searchParams.has("q")).toBe(false);
    }
  } finally {
    await ctx.close();
  }
}

it("every Settings link Den hands out is one of the known places", () => {
  expect(handedOut()).toEqual(Object.keys(HANDED_OUT).sort());
});

describe.each(BROWSERS)("a Settings link, in %s", (b) => {
  it.each(Object.entries({ ...HANDED_OUT, ...TYPED }))(
    "%s",
    async (at, want) => {
      if (skip()) return;
      await check(b, at, want);
    },
    60_000,
  );
});
