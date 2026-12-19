import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";
import { typeIntoAgent } from "../../../src/outbox/send.js";
import { locateSessionById } from "../../../src/outbox/session-files.js";
import { sharedOutbox } from "../../../src/outbox/shared.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

const TOKEN = "tok-cfg-1";
const lines: string[] = [];
let dir = "";
let srv: net.Server;
const was = {
  route: process.env.DEN_OUTBOX_SOCKET_ROUTE,
  cfg: process.env.CLAUDE_CONFIG_DIR,
};

const put = (k: string, v: string | undefined) => {
  if (v === undefined) delete process.env[k];
  else process.env[k] = v;
};

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cd2886-"));
  const sock = path.join(dir, "s.sock");
  srv = net.createServer((c) => {
    let buf = "";
    c.on("data", (b) => {
      buf += b.toString();
      const parts = buf.split("\n");
      buf = parts.pop() ?? "";
      lines.push(...parts);
    });
    c.on("error", () => undefined);
  });
  await new Promise<void>((r) => srv.listen(sock, r));
  const sessions = path.join(dir, "cfg", "sessions");
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(
    path.join(sessions, "4343.json"),
    JSON.stringify({ pid: 4343, sessionId: TOKEN, messagingSocketPath: sock }),
  );
  fs.writeFileSync(path.join(sessions, "4343.x.key"), "k".repeat(64));
  delete process.env.DEN_OUTBOX_SOCKET_ROUTE;
  process.env.CLAUDE_CONFIG_DIR = path.join(dir, "cfg");
});

afterAll(() => {
  srv.close();
  put("DEN_OUTBOX_SOCKET_ROUTE", was.route);
  put("CLAUDE_CONFIG_DIR", was.cfg);
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("a session's socket is looked up where Claude Code writes it (issue 2886)", () => {
  it("CLAUDE_CONFIG_DIR moves the sessions folder, and the home one is no longer read", () => {
    const home = path.join(dir, "home");
    const env = { CLAUDE_CONFIG_DIR: path.join(dir, "cfg") };
    expect(locateSessionById(home, TOKEN, undefined, env)?.key).toBe(
      "k".repeat(64),
    );
    expect(locateSessionById(home, TOKEN, undefined, {})).toBeNull();
  });

  const send = async (
    id: string,
    marker: string,
    claudeConfigDir: string | undefined,
    denEnv: string | undefined,
  ) => {
    fs.mkdirSync(path.join(dir, `state-${id}`, "agents"), { recursive: true });
    writeRecord(path.join(dir, `state-${id}`), {
      id,
      recordId: `rec-${id}`,
      runtime: "claude",
      workspace: "shop",
      resumeToken: TOKEN,
      session: { id: `sess-${id}` },
      ...(claudeConfigDir === undefined ? {} : { claudeConfigDir }),
    } as unknown as AgentRecord);
    put("CLAUDE_CONFIG_DIR", denEnv);
    const write = jest.fn();
    const host = {
      list: async () => [
        { ref: { id: `sess-${id}` }, name: id, exited: false },
      ],
      scrollback: async () => Buffer.from("working on it"),
      close: () => undefined,
      write,
    };
    const d = {
      stateDir: () => path.join(dir, `state-${id}`),
      connectExisting: async () => host,
    } as unknown as AgentsResolved;
    sharedOutbox(d, path.join(dir, "home"));
    await typeIntoAgent(d, id, marker);
    await new Promise((r) => setTimeout(r, 600));
    return lines.filter((l) => l.includes(marker)).length;
  };

  const stateAfterTranscript = async (id: string, folder: "cfg" | "den") => {
    const own = path.join(dir, `own-${id}`);
    const den = path.join(dir, `den-${id}`);
    fs.cpSync(path.join(dir, "cfg", "sessions"), path.join(own, "sessions"), {
      recursive: true,
    });
    await send(id, `marker-${id}`, own, den);
    const d = {
      stateDir: () => path.join(dir, `state-${id}`),
    } as unknown as AgentsResolved;
    const outbox = sharedOutbox(d);
    const [msg] = outbox.status(id);
    const project = path.join(folder === "cfg" ? own : den, "projects", "p");
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(
      path.join(project, `${TOKEN}.jsonl`),
      `${JSON.stringify({ type: "user", message: { content: `[den:${msg.id}] marker-${id}` } })}\n`,
    );
    await outbox.tick(id);
    return outbox.status(id).find((m) => m.id === msg.id)?.state;
  };

  it("a message in the transcript under the agent's own folder counts as delivered", async () => {
    expect(await stateAfterTranscript("t1", "cfg")).toBe("delivered");
  });

  it("a transcript only under Den's folder doesn't count for that agent", async () => {
    expect(await stateAfterTranscript("t2", "den")).toBe("handed");
  });

  it("an agent's own folder wins over Den's, when they differ", async () => {
    expect(
      await send(
        "a1",
        "own-folder-marker",
        path.join(dir, "cfg"),
        path.join(dir, "elsewhere"),
      ),
    ).toBe(1);
  });

  it("an agent started with no folder is looked up under the home one, whatever Den's is", async () => {
    const sessions = path.join(dir, "home", ".claude", "sessions");
    fs.mkdirSync(sessions, { recursive: true });
    fs.writeFileSync(
      path.join(sessions, "4343.json"),
      fs.readFileSync(path.join(dir, "cfg", "sessions", "4343.json")),
    );
    fs.writeFileSync(path.join(sessions, "4343.x.key"), "k".repeat(64));
    expect(
      await send("a2", "home-folder-marker", "", path.join(dir, "elsewhere")),
    ).toBe(1);
  });

  it("a record from before this field uses Den's folder", async () => {
    fs.rmSync(path.join(dir, "home", ".claude"), {
      recursive: true,
      force: true,
    });
    expect(
      await send("a3", "old-record-marker", undefined, path.join(dir, "cfg")),
    ).toBe(1);
  });
});
