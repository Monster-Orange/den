import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import {
  noteCompaction,
  readRotation,
} from "../../../src/shared/agents/rotation.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { Attention } from "../../../src/notifications/attention.js";
import { agentEnded } from "../../../src/notifications/notification-service.js";
import {
  NotificationStore,
  isOpenAsk,
} from "../../../src/notifications/notifications.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const ID = "be-dev";
const QUESTION = "Ship the export tonight?";

afterEach(cleanupRigs);

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const rec = (r: Rig) => readRecord(r.stateDir, ID)!;
const files = (r: Rig) => path.join(r.stateDir, "agent-files", ID);

function attention(r: Rig) {
  const store = new NotificationStore(r.stateDir);
  const a = new Attention({
    store,
    outputMark: async () => "m",
    nameOf: () => "Builder",
    ended: async (ids) =>
      new Map(
        ids.flatMap((id) => {
          const how = agentEnded(readRecord(r.stateDir, id), new Map());
          return how ? [[id, how] as const] : [];
        }),
      ),
  });
  return { store, a };
}

const openAsks = (store: NotificationStore) =>
  store.list().filter((n) => n.subject === `agent:${ID}` && isOpenAsk(n));

async function asked(r: Rig) {
  r.config.agents = { [ID]: { grants: [] } };
  expect(await agents(r, "start", "-w", "north", "--persona", ID)).toBe(0);
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r).session.id, Buffer.from("build the export\r"));
  await settle();
  c.close();
  const cc = path.join(r.dir, "claude-config");
  const dir = path.join(cc, "projects", "-work-north");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${rec(r).resumeToken!}.jsonl`), "{}\n");
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cc };
  const t = attention(r);
  await t.a.event(ID, "north", {
    event: "waiting",
    why: "asked",
    text: QUESTION,
  });
  return t;
}

function whileStopped(r: Rig, look: () => Promise<void>) {
  const p = r.made[0];
  const kill = p.kill.bind(p);
  p.kill = (signal: string) => {
    kill(signal);
    setTimeout(() => void look().finally(() => p.exit(143)), 50);
  };
}

function due(r: Rig) {
  const token = rec(r).resumeToken!;
  const after = readRotation(files(r))!.after;
  for (let i = 0; i < 3; i++)
    noteCompaction(files(r), { session_id: token, trigger: "auto" }, after);
  fs.writeFileSync(path.join(files(r), "handoff.md"), GOOD_HANDOFF);
}

describe("issue 3319: a question outlives the session that asked it", () => {
  it("stays through a rotation, and the new conversation is given its text", async () => {
    const r = await rig({ stopWaitMs: 5000 });
    const { store, a } = await asked(r);
    due(r);
    whileStopped(r, () => a.check());
    expect(await agents(r, "relaunch", ID)).toBe(0);
    await a.check();
    expect(openAsks(store)).toHaveLength(1);
    expect(a.waitingNow().get(ID)).toBe("asked");
    expect(rec(r).swapping).toBeUndefined();
    const first = r.made[1].args.at(-1)!;
    expect(first).toContain(QUESTION);
    expect(first).toContain(openAsks(store)[0].id);
  }, 20_000);

  it("stays when the web server restarts while the agent is between sessions", async () => {
    const r = await rig({ stopWaitMs: 5000 });
    await asked(r);
    due(r);
    const fresh = attention(r);
    whileStopped(r, () => fresh.a.reconcile());
    expect(await agents(r, "relaunch", ID)).toBe(0);
    expect(openAsks(fresh.store)).toHaveLength(1);
    expect(fresh.a.waitingNow().get(ID)).toBe("asked");
  }, 20_000);

  it("stays when an update restarts the agent on the same conversation", async () => {
    const r = await rig({ stopWaitMs: 5000 });
    const { store, a } = await asked(r);
    whileStopped(r, () => a.check());
    expect(await agents(r, "restart", ID)).toBe(0);
    await a.check();
    expect(rec(r).swapping).toBeUndefined();
    expect(openAsks(store)).toHaveLength(1);
    expect(a.waitingNow().get(ID)).toBe("asked");
  }, 20_000);

  it("stays when the swap fails and the new session never starts", async () => {
    const r = await rig({ stopWaitMs: 5000 });
    const { store, a } = await asked(r);
    due(r);
    whileStopped(r, async () => {
      r.pty.factory = () => {
        throw new Error("no pty");
      };
    });
    expect(await agents(r, "relaunch", ID)).not.toBe(0);
    expect(r.made).toHaveLength(1);
    await a.check();
    const fresh = attention(r);
    await fresh.a.reconcile();
    expect(openAsks(store)).toHaveLength(1);
    expect(a.waitingNow().get(ID)).toBe("asked");
  }, 20_000);

  it("still goes when the agent is stopped for good", async () => {
    const r = await rig({ stopWaitMs: 5000 });
    const { store, a } = await asked(r);
    whileStopped(r, async () => {});
    expect(await agents(r, "stop", ID)).toBe(0);
    await a.check();
    expect(openAsks(store)).toHaveLength(0);
  }, 20_000);
});
