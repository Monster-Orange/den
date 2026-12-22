import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { Attention } from "../../../src/notifications/attention.js";
import {
  NotificationStore,
  isOpenAsk,
} from "../../../src/notifications/notifications.js";
import { agentPagePath } from "../../../src/shared/agent-links.js";
import {
  checkAgentFolder,
  moveAgent,
  resolveAgentsDeps,
  runAgentFolder,
} from "../../../src/agents/agent-ops.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const ID = "be-dev";
const QUESTION = "Ship the export tonight?";

afterEach(cleanupRigs);

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const rec = (r: Rig) => readRecord(r.stateDir, ID)!;

async function asked() {
  let wsDir: (ws: string) => string = () => "";
  const r = await rig({
    stopWaitMs: 5000,
    workspaceServices: (ws) =>
      ws === "north"
        ? [
            { address: "shop", path: path.join(wsDir("north"), "shop") },
            { address: "notes", path: path.join(wsDir("north"), "notes") },
          ]
        : [],
  });
  wsDir = r.wsDir;
  for (const repo of ["shop", "notes"])
    fs.mkdirSync(path.join(r.wsDir("north"), repo), { recursive: true });
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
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
  const store = new NotificationStore(r.stateDir);
  const a = new Attention({
    store,
    outputMark: async () => "m",
    nameOf: () => "Builder",
  });
  await a.event(ID, "north", {
    event: "waiting",
    why: "asked",
    text: QUESTION,
  });
  const open = () =>
    store.list().filter((n) => n.subject === `agent:${ID}` && isOpenAsk(n));
  return { r, store, open };
}

async function folded(r: Rig) {
  const d = resolveAgentsDeps(r.deps);
  const c = checkAgentFolder(d, { agent: ID, repo: "notes" });
  if (!c.ok) throw new Error(c.error);
  return runAgentFolder(d, { ...c.args });
}

describe("issue 3338: a kept question and a changed folder or project", () => {
  it("a folder change tells the new conversation the question", async () => {
    const { r, open } = await asked();
    const out = await folded(r);
    expect(out).toMatchObject({ ok: true, restarted: true });
    expect(open()).toHaveLength(1);
    const first = r.made[1].args.at(-1)!;
    expect(first).toContain(QUESTION);
    expect(first).toContain(open()[0].id);
  }, 20_000);

  it("a folder change with no open question gives the new conversation no first prompt", async () => {
    const { r, open, store } = await asked();
    store.remove((n) => isOpenAsk(n));
    expect(open()).toHaveLength(0);
    await folded(r);
    expect(r.made[1].args.join(" ")).not.toContain(QUESTION);
  }, 20_000);

  it("a project move points the question at the new project, not the old", async () => {
    const { r, open } = await asked();
    expect(open()[0]).toMatchObject({
      scope: "workspace/north",
      link: agentPagePath("north", ID),
    });
    await moveAgent(resolveAgentsDeps(r.deps), ID, undefined, "south", "now");
    expect(open()).toHaveLength(1);
    expect(open()[0]).toMatchObject({
      scope: "workspace/south",
      link: agentPagePath("south", ID),
    });
  }, 20_000);

  it("a move leaves another agent's question where it was", async () => {
    const { r, store, open } = await asked();
    const other = new Attention({
      store,
      outputMark: async () => "m",
      nameOf: () => "Other",
    });
    await other.event("other-agent", "north", {
      event: "waiting",
      why: "asked",
      text: "Another question?",
    });
    await moveAgent(resolveAgentsDeps(r.deps), ID, undefined, "south", "now");
    const theirs = store
      .list()
      .filter((n) => n.subject === "agent:other-agent");
    expect(theirs[0]).toMatchObject({ scope: "workspace/north" });
    expect(open().filter((n) => n.subject === `agent:${ID}`)).toHaveLength(1);
  }, 20_000);
});
