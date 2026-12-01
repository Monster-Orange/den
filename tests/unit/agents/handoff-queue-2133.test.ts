import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { readRotation } from "../../../src/shared/agents/rotation.js";
import {
  askForHandoff,
  handoffQueueTick,
  resolveAgentsDeps,
  type AgentsResolved,
} from "../../../src/agents/agent-ops.js";
import {
  cancelQueuedHandoff,
  queuedHandoff,
} from "../../../src/agents/handoff-queue.js";
import { AGENTS_HELP, cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
  await cleanupRigs();
});

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const rec = (r: Rig, id: string) => readRecord(r.stateDir, id)!;
const files = (r: Rig, id: string) => path.join(r.stateDir, "agent-files", id);

async function started(r: Rig, id = "be-dev"): Promise<string> {
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
  r.deps.stopWaitMs = 2000;
  expect(await agents(r, "start", "-w", "north", "--persona", id)).toBe(0);
  for (const pty of r.made) {
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
  }
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r, id).session.id, Buffer.from("build the export\r"));
  await settle();
  c.close();
  return rec(r, id).resumeToken!;
}

const mtimes: Record<string, Date> = {};
function turn(r: Rig, id: string, busy: boolean): void {
  const dir = path.join(r.dir, "cc", "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  const line = JSON.stringify({
    type: "assistant",
    message: {
      stop_reason: busy ? "tool_use" : "end_turn",
      content: [{ type: "text", text: "ok" }],
    },
  });
  const file = path.join(dir, `${rec(r, id).resumeToken}.jsonl`);
  fs.writeFileSync(file, `${line}\n`);
  const t = (mtimes[file] ??= new Date(Date.now()));
  fs.utimesSync(file, t, t);
}

function sender() {
  const sent: { session: string; text: string }[] = [];
  const send = async (
    _d: AgentsResolved,
    session: string,
    _rt: string,
    text: string,
  ) => {
    sent.push({ session, text });
    return true;
  };
  return { sent, send };
}

const T0 = new Date();
const later = (ms: number) => new Date(T0.getTime() + ms);

async function busyAgent(r: Rig) {
  await started(r);
  turn(r, "be-dev", true);
  return resolveAgentsDeps(r.deps);
}

describe("a handoff asked mid-turn waits for the turn to end (issue 2133)", () => {
  it("a busy agent: queued at once, nothing sent; the turn ends and the tick sends it", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    const { sent, send } = sender();
    const out = await askForHandoff(d, "be-dev", "north", send, {
      relaunch: true,
    });
    expect(out).toMatchObject({ id: "be-dev", queued: true });
    expect(out.already).toBeUndefined();
    expect(sent).toEqual([]);
    expect(queuedHandoff(d, rec(r, "be-dev"))).toMatchObject({
      relaunch: true,
    });

    expect(await handoffQueueTick(d, later(15_000), { send })).toEqual([]);
    expect(sent).toEqual([]);

    turn(r, "be-dev", false);
    expect(await handoffQueueTick(d, later(30_000), { send })).toEqual([
      { kind: "fired", agent: "be-dev", workspace: "north", relaunch: true },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("handoff");
    expect(readRotation(files(r, "be-dev"))?.relaunchWanted).toBe(true);
    expect(queuedHandoff(d, rec(r, "be-dev"))).toBeNull();
  });

  it("a second request says it is already queued; one entry stays", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    const { send } = sender();
    await askForHandoff(d, "be-dev", "north", send, { relaunch: true });
    const again = await askForHandoff(d, "be-dev", "north", send);
    expect(again).toMatchObject({ queued: true, already: true });
    expect(again.relaunchAdded).toBeUndefined();
    expect(queuedHandoff(d, rec(r, "be-dev"))).toMatchObject({
      relaunch: true,
    });
  });

  it("relaunch asked after a plain handoff is queued: the entry becomes relaunch and fires with it (issue 2137)", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    const { sent, send } = sender();
    await askForHandoff(d, "be-dev", "north", send);
    const first = queuedHandoff(d, rec(r, "be-dev"))!;
    const again = await askForHandoff(d, "be-dev", "north", send, {
      relaunch: true,
    });
    expect(again).toMatchObject({
      queued: true,
      already: true,
      relaunchAdded: true,
    });
    expect(queuedHandoff(d, rec(r, "be-dev"))).toEqual({
      ...first,
      relaunch: true,
    });
    turn(r, "be-dev", false);
    expect(await handoffQueueTick(d, later(30_000), { send })).toEqual([
      { kind: "fired", agent: "be-dev", workspace: "north", relaunch: true },
    ]);
    expect(sent).toHaveLength(1);
    expect(readRotation(files(r, "be-dev"))?.relaunchWanted).toBe(true);
  });

  it("cancel clears it: the turn ends and nothing is sent", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    const { sent, send } = sender();
    await askForHandoff(d, "be-dev", "north", send);
    expect(cancelQueuedHandoff(d, rec(r, "be-dev"))).toBe(true);
    expect(cancelQueuedHandoff(d, rec(r, "be-dev"))).toBe(false);
    turn(r, "be-dev", false);
    expect(await handoffQueueTick(d, later(30_000), { send })).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("expiry: past the Setting's minutes it is dropped and the person is told", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    const { sent, send } = sender();
    await askForHandoff(d, "be-dev", "north", send);
    const ms = d.agentsConfig().handoffQueueMs;
    expect(ms).toBe(30 * 60_000);
    const at = Date.parse(queuedHandoff(d, rec(r, "be-dev"))!.at);
    const tick = (t: number) => handoffQueueTick(d, new Date(t), { send });
    expect(await tick(at + ms - 1000)).toEqual([]);
    expect(await tick(at + ms + 1000)).toEqual([
      { kind: "expired", agent: "be-dev", workspace: "north", relaunch: false },
    ]);
    expect(queuedHandoff(d, rec(r, "be-dev"))).toBeNull();
    expect(sent).toEqual([]);
    const notes = new NotificationStore(r.stateDir)
      .list()
      .filter((n) => n.subject === "agent:be-dev");
    expect(notes.map((n) => n.msg?.key)).toContain("bell.m.turnWaitExpired");
    expect(notes[0].msg?.vars).not.toHaveProperty("what");
  });

  it("stop clears it: a stopped agent has nothing queued, and the tick drops it", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    const { sent, send } = sender();
    await askForHandoff(d, "be-dev", "north", send);
    expect(await agents(r, "stop", "be-dev")).toBe(0);
    r.made[r.made.length - 1].exit(0);
    await settle();
    expect(queuedHandoff(d, rec(r, "be-dev"))).toBeNull();
    expect(await handoffQueueTick(d, later(30_000), { send })).toEqual([
      { kind: "dropped", agent: "be-dev", workspace: "north", relaunch: false },
    ]);
    expect(
      fs.existsSync(path.join(files(r, "be-dev"), "handoff-queued.json")),
    ).toBe(false);
    expect(sent).toEqual([]);
  });

  it("--now sends at once mid-turn and queues nothing", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    const { sent, send } = sender();
    const out = await askForHandoff(d, "be-dev", "north", send, { now: true });
    expect(out.queued).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(queuedHandoff(d, rec(r, "be-dev"))).toBeNull();
  });
});

describe("the CLI and the route answer queued, not an error (issue 2133)", () => {
  it("the usage line names --now and --cancel (issue 2137)", () => {
    const line = AGENTS_HELP.lines.find((l) =>
      l.startsWith("{cli} agents handoff <id>"),
    );
    expect(line).toContain("--now");
    expect(line).toContain("--cancel");
  });

  it("agents handoff mid-turn: exit 0, says Queued; --cancel clears it", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    r.out.length = 0;
    expect(await agents(r, "handoff", "be-dev")).toBe(0);
    expect(r.out.join("\n")).toContain(
      "Queued: be-dev hands off when its current turn ends",
    );
    expect(await agents(r, "handoff", "be-dev")).toBe(0);
    expect(r.out.join("\n")).toContain("already queued");
    expect(await agents(r, "handoff", "be-dev", "--cancel")).toBe(0);
    expect(queuedHandoff(d, rec(r, "be-dev"))).toBeNull();
  });

  it("POST …/handoff mid-turn: 200 {queued: true}; {cancel: true} clears it", async () => {
    const r = await rig();
    const d = await busyAgent(r);
    const srv = http.createServer((req, res) => {
      void handleAgentRoutes(req, res, new URL(req.url!, "http://x").pathname, {
        agents: r.deps,
      }).then((done) => {
        if (!done) res.writeHead(404).end();
      });
    });
    servers.push(srv);
    await new Promise<void>((res) => srv.listen(0, "localhost", () => res()));
    const port = (srv.address() as AddressInfo).port;
    const post = async (body: unknown) => {
      const res = await fetch(
        `http://localhost:${port}/api/workspaces/north/agents/be-dev/handoff`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      return { status: res.status, json: await res.json() };
    };
    expect(await post({ relaunch: true })).toEqual({
      status: 200,
      json: { ok: true, agent: "be-dev", relaunch: true, queued: true },
    });
    expect((await post({})).json).toMatchObject({
      queued: true,
      already: true,
    });
    const list = (await (
      await fetch(`http://localhost:${port}/api/workspaces/north/agents`)
    ).json()) as { agents: { agent: string; handoffQueued?: unknown }[] };
    expect(list.agents.find((a) => a.agent === "be-dev")).toMatchObject({
      handoffQueued: { relaunch: true },
    });
    expect(await post({ cancel: true })).toEqual({
      status: 200,
      json: { ok: true, agent: "be-dev", cancelled: true },
    });
    expect(queuedHandoff(d, rec(r, "be-dev"))).toBeNull();
    await post({});
    expect((await post({ relaunch: true })).json).toMatchObject({
      queued: true,
      already: true,
      relaunch: true,
      relaunchAdded: true,
    });
  });
});
