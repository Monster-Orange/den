import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

const STUB = [
  'if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi',
  `if [ "$1" = "--help" ]; then printf '%s\\n' 'Options:' '  --permission-mode <mode>   Permission mode to use for the session' '                             (choices: "acceptEdits", "auto", "bypassPermissions", "manual", "dontAsk", "plan")' '  --plugin-dir <path>        Load plugins'; exit 0; fi`,
  'echo "$@" >> "$TMP/argv.txt"',
  "exec sleep 100000",
].join("\n");

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;
const OUT = process.env.DEN_2878_REAL ?? "";
const BAR = '[data-note="tools-stale"]';
const ALL = `${BAR} [data-act="tools-restart-all"]`;
const say: unknown[] = [];
let made = "";

beforeAll(async () => {
  const { chromium } = await import("playwright");
  browser = await launchBrowser(chromium);
  s = await startAgentsPageServer({
    realPty: true,
    scripts: { claude: STUB },
  });
}, 90_000);
afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
  if (made) fs.rmSync(made, { recursive: true, force: true });
});

const status = (p: Page) =>
  p.evaluate(() =>
    fetch("/api/agents/restart-status").then((r) => r.json()),
  ) as Promise<{
    agents: { id: string; state: string }[];
    run: { total: number; done: number } | null;
  }>;

describe("issue 2878 on a real server with real processes", () => {
  it("a job refuses one agent, a turn queues the other, and both come back in their own conversations", async () => {
    const host = await connectHost(sessionPaths(s!.stateDir).socket);
    const tdir = path.join(s!.tmp, "home", ".claude", "projects", "-seeded");
    const rec = (type: string, extra: object) =>
      JSON.stringify({
        type,
        timestamp: new Date().toISOString(),
        cwd: s!.wsDir("north"),
        ...extra,
      }) + "\n";
    const ended = {
      message: {
        role: "assistant",
        stop_reason: "end_turn",
        content: [{ type: "text", text: "done" }],
      },
    };
    const ids: Record<string, string> = {};
    for (const id of ["ana", "bo"]) {
      const info = await host.start({
        name: `acme-north:${id}`,
        cwd: s!.wsDir("north"),
        argv: ["sh"],
        env: { PATH: process.env.PATH ?? "" },
        cols: 80,
        rows: 24,
      });
      ids[id] = info.ref.id;
      s!.seed({
        resumeToken: `tok-${id}`,
        id,
        persona: "planner",
        workspace: "north",
        session: { backend: "den-pty", id: info.ref.id },
        sessionName: `acme-north:${id}`,
        denVersion: "0.0.1-old",
      } as never);
    }
    fs.writeFileSync(path.join(tdir, "tok-ana.jsonl"), rec("assistant", ended));
    fs.writeFileSync(
      path.join(tdir, "tok-bo.jsonl"),
      rec("user", { message: { role: "user", content: "keep working" } }),
    );
    const snap = path.join(s!.tmp, "shell-snapshots", "snapshot-zz.sh");
    fs.mkdirSync(path.dirname(snap), { recursive: true });
    const up = path.join(s!.tmp, "job-up");
    fs.writeFileSync(snap, `: > ${up}\nsleep 900\n`);
    const upSeen = new Promise<void>((done) => {
      const w = fs.watch(s!.tmp, () => {
        if (fs.existsSync(up)) {
          w.close();
          done();
        }
      });
    });
    host.write(ids.ana, new TextEncoder().encode(`sh ${snap} &\n`));
    await upSeen;

    const dir =
      OUT || (made = fs.mkdtempSync(path.join(os.tmpdir(), "den-2878-real-")));
    const shots = (n: string) => path.join(dir, n);
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 900 },
    });
    const [newest] = (await (
      await fetch(`${s!.base}/api/changelog`)
    ).json()) as { version: string }[];
    const seen = (v: string) => {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        globalThis.localStorage?.setItem(k, v);
    };
    await ctx.addInitScript(seen, newest?.version ?? "");
    const p = await ctx.newPage();
    await signInPage(p, s!.stateDir, s!.base, "/agents");
    await p.waitForSelector(`${ALL}:not([disabled])`, { timeout: 30_000 });
    await p.screenshot({ path: shots("real-1-offer-both-stale.png") });
    await p.click(ALL);
    await p.waitForSelector('[data-rs-agent="ana"][data-rs-state="job"]', {
      timeout: 20_000,
    });
    await p.waitForSelector('[data-rs-agent="bo"][data-rs-wait]', {
      timeout: 20_000,
    });
    say.push({ afterPress: await status(p) });
    expect(await p.locator(ALL).count()).toBe(0);
    await p.screenshot({ path: shots("real-2-ana-job-bo-queued.png") });

    const c2 = await browser!.newContext({
      viewport: { width: 390, height: 844 },
      colorScheme: "dark",
    });
    await c2.addInitScript(seen, newest?.version ?? "");
    const q = await c2.newPage();
    await signInPage(q, s!.stateDir, s!.base, "/agents");
    await q.waitForSelector(`${BAR}[data-restart-run]`, { timeout: 30_000 });
    await q.screenshot({ path: shots("real-3-single-bar-dark-390.png") });
    await c2.close();

    await p.click('[data-rs-agent="ana"] [data-rs-now]');
    fs.appendFileSync(path.join(tdir, "tok-bo.jsonl"), rec("assistant", ended));
    await p.waitForSelector('[data-rs-agent="ana"][data-rs-state="job"]', {
      state: "detached",
      timeout: 20_000,
    });
    await p.screenshot({ path: shots("real-4-restarting.png") });
    await until(
      "the restart run to end",
      () =>
        p.evaluate(() =>
          fetch("/api/agents/restart-status")
            .then((r) => r.json())
            .then((o) => !o.run),
        ),
      { timeout: 120_000, every: 1000 },
    );
    say.push({ finished: await status(p) });
    await p.waitForSelector(BAR, { state: "detached", timeout: 20_000 });
    await p.screenshot({ path: shots("real-5-after.png") });
    const argvFile = path.join(s!.tmp, "argv.txt");
    const argv = fs.existsSync(argvFile)
      ? fs.readFileSync(argvFile, "utf-8")
      : "";
    fs.writeFileSync(shots("stub-claude-argv.txt"), argv);
    fs.writeFileSync(
      shots("real-den-log.txt"),
      say.map((x) => JSON.stringify(x)).join("\n") + "\n",
    );
    expect(argv.includes("tok-ana")).toBe(true);
    expect(argv.includes("tok-bo")).toBe(true);
    host.close();
    await ctx.close();
  }, 240_000);
});
