import type { ChildProcess } from "child_process";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  bindActorSession,
  mintActorToken,
} from "../../../src/sign-in/actor-token.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { spawnServer, stopServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
const NAME = "proposed.den-test.example";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let mcp: ChildProcess | null = null;
let next = 10;
let address = "";
const waiting = new Map<number, (msg: Record<string, unknown>) => void>();

function send(msg: Record<string, unknown>): void {
  mcp!.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
}

function request(method: string, params: Record<string, unknown>) {
  const id = next++;
  return new Promise<Record<string, unknown>>((done) => {
    waiting.set(id, done);
    send({ id, method, params });
  });
}

async function startAgentMcp(): Promise<void> {
  const host = await connectHost(sessionPaths(s!.stateDir).socket);
  const sessionName = "den-server:server";
  const info = await host.start({
    name: sessionName,
    cwd: s!.tmp,
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  s!.seed({
    id: "server",
    persona: "server",
    runtime: "den-claude",
    workspace: "den-server",
    session: { backend: "den-pty", id: info.ref.id },
    sessionName,
  });
  const { token, key } = mintActorToken(s!.stateDir, {
    agentId: "server",
    workspace: "den-server",
    sessionName,
  });
  bindActorSession(s!.stateDir, key, info.ref.id);
  const root = path.join(s!.tmp, "dist");
  mcp = spawnServer(
    path.join(ENGINE, "bin", "den"),
    [
      "mcp",
      "--port",
      String(s!.port),
      "--workspace",
      "den-server",
      "--actor",
      "agent:server",
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        HOME: path.join(s!.tmp, "home"),
        DEN_ROOT: root,
        ACME_HOME: s!.stateDir,
        DEN_ACTOR_TOKEN: token,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  let buf = "";
  mcp.stdout!.on("data", (d: Buffer) => {
    buf += d.toString();
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines.filter((l) => l.startsWith("{"))) {
      const msg = JSON.parse(line) as { id?: number };
      waiting.get(msg.id!)?.(msg as Record<string, unknown>);
      waiting.delete(msg.id!);
    }
  });
  await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test-agent", version: "1" },
  });
  send({ method: "notifications/initialized" });
}

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({
    preload: path.join(__dirname, "helpers", "test-name-preload.mjs"),
  });
  address = `http://${NAME}:${s.port}`;
  await startAgentMcp();
}, 120_000);

afterAll(async () => {
  if (mcp) await stopServer(mcp);
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

async function person(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await signInPage(p, s!.stateDir, s!.base, "/");
  return p;
}

const propose = async (url: string) => {
  const reply = (await request("tools/call", {
    name: "web_url_set",
    arguments: { url, note: "the saved address is missing" },
  })) as { result: { isError?: boolean; content: { text: string }[] } };
  return reply.result;
};

const saved = async (p: Page) =>
  (await (await p.request.get(`${s!.base}/api/web-url`)).json()) as {
    url: string | null;
    confirmed?: boolean;
  };

const closed = (p: Page) =>
  p.waitForSelector("#den-ap-dlg[open]", {
    state: "detached",
    timeout: 20_000,
  });

describe("issue 869: the agent proposes the address, the person Allows it", () => {
  it("Deny leaves the address as it was", async () => {
    if (skip()) return;
    const p = await person();
    try {
      const before = await saved(p);
      const asked = propose(address);
      await p.waitForSelector("#den-ap-dlg[open]", { timeout: 20_000 });
      await p.click("#den-ap-deny");
      await closed(p);
      await asked;
      expect((await saved(p)).url).toBe(before.url);
    } finally {
      await p.context().close();
    }
  }, 90_000);

  it("Allow in the browser saves it as the confirmed address", async () => {
    if (skip()) return;
    const p = await person();
    try {
      const asked = propose(address);
      await p.waitForSelector("#den-ap-dlg[open]", { timeout: 20_000 });
      await p.click("#den-ap-review");
      expect(await p.textContent("#den-ap-det")).toContain(address);
      await p.click("#den-ap-allow");
      await closed(p);
      expect((await asked).isError).not.toBe(true);
      expect(await saved(p)).toMatchObject({ url: address, confirmed: true });
    } finally {
      await p.context().close();
    }
  }, 90_000);

  it("an address that doesn't answer is never asked about", async () => {
    if (skip()) return;
    const reply = await propose("http://nothing.invalid:9");
    expect(reply.isError).toBe(true);
  }, 90_000);
});
