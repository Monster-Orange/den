import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  markInterrupted,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import {
  hubToolsMissing,
  mcpReconnect,
} from "../../../src/ui/cli/mcp-reconnect.js";
import {
  HUB_PROOF_MS,
  noteHubMcpAnswer,
  noteHubMcpProof,
} from "../../../src/shared/agents/hub-mcp-connect.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const IDS = ["helper", "planner"];
const HUB = async () => ({
  url: "https://hub.example.test",
  token: "hubi_TESTONLY_back",
});

function endOnTerm(r: Rig): void {
  r.deps.stopWaitMs = 3_000;
  const push = r.made.push.bind(r.made);
  let pid = 4_000_000;
  r.made.push = (...ps) => {
    for (const p of ps) {
      Object.defineProperty(p, "pid", { value: (pid += 10) });
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
}

function endedTurn(r: Rig, token: string): void {
  const cwd = r.wsDir("north");
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${token}.jsonl`);
  fs.writeFileSync(
    file,
    JSON.stringify({ type: "user", cwd, message: { content: "Go" } }) +
      "\n" +
      JSON.stringify({
        type: "assistant",
        message: {
          stop_reason: "end_turn",
          content: [{ type: "text", text: "Done." }],
        },
      }) +
      "\n",
  );
  const t = new Date(Date.now() - 60_000);
  fs.utimesSync(file, t, t);
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
}

const sessionOfAgent = (r: Rig, id: string) =>
  readRecord(r.stateDir, id)!.session.id;

async function pidOf(r: Rig, id: string): Promise<number> {
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  const s = (await c.list()).find((x) => x.ref.id === sessionOfAgent(r, id));
  c.close();
  return s!.pid;
}

async function until(ok: () => boolean, what: string): Promise<void> {
  const end = Date.now() + 15_000;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((res) => setTimeout(res, 25));
  }
}

describe("issue 2276: agents resumed while Hub was down", () => {
  it("all end up restarted once Hub is back, the one with a background job after the job ends", async () => {
    const r = await rig({ hub: HUB });
    const packs = path.join(r.dir, "personas");
    fs.mkdirSync(packs, { recursive: true });
    for (const id of IDS)
      fs.writeFileSync(
        path.join(packs, `${id}.md`),
        `---\nname: ${id}\n---\nYou work.\n`,
      );
    r.config.personaPacks = ["personas"];
    endOnTerm(r);
    for (const id of IDS) {
      expect(
        await cmdAgents(["start", "-w", "north", "--persona", id], r.deps),
      ).toBe(0);
      await settle();
      endedTurn(r, readRecord(r.stateDir, id)!.resumeToken!);
    }
    await r.restartHost();
    r.config = { ...r.config, restartWaitMs: 100 };
    const d = resolveAgentsDeps(r.deps);
    const found = await markInterrupted(d, {
      restoreAll: true,
      hubUp: async () => false,
      hubWaitMs: 20,
      hubPollMs: 10,
    });
    expect(found.withoutHub.sort()).toEqual(IDS);

    const jobPid = await pidOf(r, "helper");
    let jobRuns = true;
    r.deps.processes = () =>
      jobRuns
        ? [
            {
              pid: jobPid + 2,
              ppid: jobPid,
              secs: 600,
              command:
                "/bin/zsh -c source /home/x/.claude/shell-snapshots/snapshot-zsh-1-ab.sh && eval 'npm run e2e'",
            },
          ]
        : [];
    const deps = resolveAgentsDeps(r.deps);
    const later = () => Date.now() + HUB_PROOF_MS + 1;
    const rc = mcpReconnect(deps, {
      hubUp: async () => true,
      attempts: () => 0,
      pollMs: 20,
      heldPollMs: 50,
      now: later,
    });
    const restarted = async () => {
      const before = r.made.length;
      const began = (await rc.tick()).sort();
      await until(
        () => r.made.length > before || !began.length,
        "a new session",
      );
      r.made.slice(before).forEach((p) => p.emit("> "));
      await rc.pending();
      await until(() => rc.waiting().length === 0, "the note typed");
      return began;
    };
    const first = Object.fromEntries(IDS.map((i) => [i, sessionOfAgent(r, i)]));

    expect(await restarted()).toEqual(IDS);
    expect(sessionOfAgent(r, "planner")).not.toBe(first.planner);
    expect(sessionOfAgent(r, "helper")).toBe(first.helper);

    jobRuns = false;
    expect(await restarted()).toEqual(["helper"]);
    expect(sessionOfAgent(r, "helper")).not.toBe(first.helper);

    for (const id of IDS) {
      noteHubMcpAnswer(r.stateDir, id, { ok: true });
      noteHubMcpProof(r.stateDir, id);
    }
    expect(await hubToolsMissing(deps, later())).toEqual([]);
  }, 90_000);
});
