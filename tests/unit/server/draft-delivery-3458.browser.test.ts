import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import type { Browser } from "playwright";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  bindActorSession,
  mintActorToken,
} from "../../../src/sign-in/actor-token.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { signIn } from "./helpers/signed-in.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import { until } from "../helpers/find.js";

const TOKEN = "3458c1ea-4ed0-4a47-9b0d-5a1e5ca9e001";
const NAME = "g3458-draft-browser";
const SECOND = "g3458-second-notice";
const THIRD = "g2886-words-left";
const RULE = "─".repeat(40);
const boxed = (line: string) =>
  `\x1b[2J\x1b[H${RULE}\r\n  ${line}\r\n${RULE}\r\n  ? for shortcuts\x1b[1;1H\r\n> `;
const EMPTY = boxed("");
const SUGGESTED = boxed("\x1b[2mcommit this change\x1b[22m");
const LEFT = boxed("xk");

let s: AgentsPageServer | null = null;
let host: HostClient | null = null;
let browser: Browser | null = null;
let server: net.Server | null = null;
let tmp = "";

const line = (type: string, message: object) =>
  `${JSON.stringify({ type, timestamp: new Date().toISOString(), message })}\n`;
const idleTurn = () =>
  line("user", { role: "user", content: "plan the release" }) +
  line("assistant", {
    role: "assistant",
    stop_reason: "end_turn",
    content: [],
  });

type Row = {
  text: string;
  state: string;
  route?: string;
  detail?: string;
};

const textOf = (r: { message?: { content?: unknown } }) =>
  String(r.message?.content ?? "");

function standIn(transcript: string) {
  const add = (o: object) =>
    fs.appendFileSync(
      transcript,
      `${JSON.stringify({ timestamp: new Date().toISOString(), ...o })}\n`,
    );
  const read = (content: string) => {
    add({ type: "user", message: { role: "user", content } });
    add({
      type: "assistant",
      message: { role: "assistant", stop_reason: "end_turn", content: [] },
    });
  };
  let box = "";
  const keys = (data: Buffer) => {
    const chunk = data.toString("utf8");
    if (chunk === "\x1b") {
      box = "";
      return;
    }
    // eslint-disable-next-line no-control-regex
    box += chunk.replace(/\x1b\[[0-9;?]*[~a-zA-Z]/g, "");
    const lines = box.split("\r");
    box = lines.pop()!;
    for (const l of lines) if (l) read(l);
  };
  const socket = (key: string) =>
    net.createServer((c) => {
      let buf = "";
      let authed = false;
      c.on("error", () => undefined);
      c.on("data", (d) => {
        buf += d.toString();
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const l of lines.filter(Boolean)) {
          const j = JSON.parse(l) as {
            type: string;
            key?: string;
            message?: { content?: unknown };
          };
          if (j.type === "auth") {
            authed = j.key === key;
            if (!authed) return void c.destroy();
            continue;
          }
          const content = j.message?.content;
          if (authed && j.type === "user" && typeof content === "string") {
            add({ type: "queue-operation", operation: "enqueue", content });
            add({ type: "queue-operation", operation: "dequeue" });
            read(`Another Claude session sent a message:\n${content}`);
          }
        }
      });
    });
  const records = () =>
    fs
      .readFileSync(transcript, "utf8")
      .split("\n")
      .filter(Boolean)
      .map(
        (l) =>
          JSON.parse(l) as { type: string; message?: { content?: unknown } },
      );
  return { keys, socket, records };
}

const socketRoute = process.env.DEN_OUTBOX_SOCKET_ROUTE;

beforeAll(async () => {
  const { chromium } = await import("playwright");
  browser = await launchBrowser(chromium);
  delete process.env.DEN_OUTBOX_SOCKET_ROUTE;
  s = await startAgentsPageServer();
  host = await connectHost(sessionPaths(s.stateDir).socket);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "s3458-"));
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  await closeBrowserSuite({ browsers: [browser], servers: [host, s] });
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  if (socketRoute !== undefined)
    process.env.DEN_OUTBOX_SOCKET_ROUTE = socketRoute;
});

describe("issue 3458: a draft typed and cleared, with grey text on the line", () => {
  it("lets one Den message arrive, exactly once", async () => {
    const info = await host!.start({
      name: "acme-north:planner",
      cwd: s!.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    const pty = s!.made.at(-1)!;
    pty.echo = false;
    const typed = () => Buffer.concat(pty.writes).toString();

    const claude = path.join(s!.tmp, "home", ".claude");
    s!.seed({
      id: "planner",
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: "acme-north:planner",
      resumeToken: TOKEN,
      claudeConfigDir: claude,
    });
    const transcript = path.join(
      claude,
      "projects",
      "-seeded",
      `${TOKEN}.jsonl`,
    );
    fs.writeFileSync(transcript, idleTurn());
    const stub = standIn(transcript);
    const write = pty.write.bind(pty);
    pty.write = (data: Buffer) => {
      write(data);
      stub.keys(data);
    };
    const key = "k".repeat(64);
    const sock = path.join(tmp, "s.sock");
    server = stub.socket(key);
    await new Promise<void>((r) => server!.listen(sock, r));
    const sessions = path.join(claude, "sessions");
    fs.mkdirSync(sessions, { recursive: true });
    fs.writeFileSync(
      path.join(sessions, "4343.json"),
      JSON.stringify({
        pid: 4343,
        sessionId: TOKEN,
        messagingSocketPath: sock,
      }),
    );
    fs.writeFileSync(path.join(sessions, "4343.x.key"), key);
    pty.emit(EMPTY);

    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 900 },
    });
    await signIn(ctx, s!.stateDir, s!.base);
    await seeWhatsNew(ctx, s!.base);
    const page = await ctx.newPage();
    let heard = false;
    page.on("websocket", (w) => {
      if (new URL(w.url()).pathname.endsWith("/io"))
        w.on("framereceived", () => (heard = true));
    });
    await page.goto(`${s!.base}/agents?project=north&agent=planner`);
    const terminal = page.getByRole("textbox", { name: "Terminal input" });
    await terminal.waitFor({ state: "attached", timeout: 30_000 });
    await until("the terminal's socket to answer", async () => heard);
    await terminal.focus();
    await page.keyboard.type("zq", { delay: 100 });
    await until("the typed keys to reach the agent", async () =>
      /z.*q/s.test(typed()),
    );
    pty.emit("zq");
    const escapes = () => typed().split("\x1b").length - 1;
    for (const n of [1, 2]) {
      await page.keyboard.press("Escape");
      await until(`Escape ${n} to reach the agent`, async () => escapes() >= n);
    }
    await page.goto(`${s!.base}/`);
    pty.emit(SUGGESTED);

    const { token, key: actorKey } = mintActorToken(s!.stateDir, {
      agentId: "planner",
      workspace: "north",
      sessionName: "acme-north:planner",
    });
    bindActorSession(s!.stateDir, actorKey, info.ref.id);
    const notify = async (name: string) => {
      const file = path.join(tmp, name);
      const made = await fetch(`${s!.base}/api/agents/self/github-watches`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ file }),
      });
      expect(made.status).toBe(200);
      fs.writeFileSync(file, "x");
    };
    const outbox = path.join(s!.stateDir, "outbox.json");
    const rows = (name: string): Row[] => {
      if (!fs.existsSync(outbox)) return [];
      const all = JSON.parse(fs.readFileSync(outbox, "utf8")) as Record<
        string,
        Row[]
      >;
      return (all.planner ?? []).filter((m) => m.text.includes(name));
    };
    const reads = (name: string) =>
      stub
        .records()
        .filter(
          (r) =>
            r.type === "user" &&
            textOf(r).includes("[den:") &&
            textOf(r).includes(name),
        ).length;
    let awaited = NAME;
    const delivered = (name: string) => {
      awaited = name;
      return until(
        `Den to mark ${name} delivered`,
        async () =>
          rows(name).length > 0 &&
          rows(name).every((m) => m.state === "delivered"),
        { timeout: 75_000 },
      );
    };
    try {
      await notify(NAME);
      await delivered(NAME);
      await notify(SECOND);
      await delivered(SECOND);
      awaited = NAME;
      expect([reads(NAME), rows(NAME).length]).toEqual([1, 1]);

      heard = false;
      await page.goto(`${s!.base}/agents?project=north&agent=planner`);
      await terminal.waitFor({ state: "attached", timeout: 30_000 });
      await until("the terminal's socket to answer", async () => heard);
      await terminal.focus();
      const before = typed().length;
      await page.keyboard.type("xk", { delay: 100 });
      await until("the unsent words to reach the agent", async () =>
        /x.*k/s.test(typed().slice(before)),
      );
      pty.emit(LEFT);
      await page.goto(`${s!.base}/`);
      const left = typed().length;
      await notify(THIRD);
      await delivered(THIRD);
      expect([
        reads(THIRD),
        rows(THIRD).map((m) => m.route),
        typed().slice(left),
      ]).toEqual([1, ["socket"], ""]);
    } catch (cause) {
      const facts = {
        awaited,
        reads: reads(awaited),
        rows: rows(awaited).map((m) => ({
          state: m.state,
          route: m.route,
          why: m.detail,
        })),
        den: s!
          .log()
          .split("\n")
          .filter((l) => l.includes("reason=") && l.includes("planner")),
        last: stub.records().at(-1),
      };
      throw new Error(`${String(cause)}\n${JSON.stringify(facts)}`);
    }
  }, 180_000);
});
