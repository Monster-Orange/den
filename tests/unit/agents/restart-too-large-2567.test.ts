import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { SETTINGS_TOO_LARGE } from "../../../src/shared/agents/settings-size.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  moveAgent,
  resolveAgentsDeps,
  restartAgent,
} from "../../../src/agents/agent-ops.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

function endOnTerm(r: Rig): void {
  r.deps.stopWaitMs = 3_000;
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
}

async function running(): Promise<Rig> {
  const r = await rig();
  endOnTerm(r);
  const dir = path.join(r.dir, "claude-config");
  fs.mkdirSync(dir, { recursive: true });
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: dir };
  expect(
    await cmdAgents(
      ["start", "-w", "north", "--persona", "planner", "--id", "planner"],
      r.deps,
    ),
  ).toBe(0);
  await settle();
  return r;
}

async function stateOf(r: Rig): Promise<string> {
  r.out.length = 0;
  expect(await cmdAgents(["list", "-w", "north", "--json"], r.deps)).toBe(0);
  const rows = JSON.parse(r.out.join("\n")) as Array<Record<string, unknown>>;
  return String(rows.find((x) => x.agent === "planner")?.state);
}

function tooLarge(r: Rig): string[] {
  const rec = readRecord(r.stateDir, "planner")!;
  writeRecord(r.stateDir, {
    ...rec,
    allow: Array.from(
      { length: 60_000 },
      (_, i) => `cmd-${i}-${"x".repeat(60)}`,
    ),
  });
  const killed: string[] = [];
  for (const p of r.made) {
    const kill = p.kill.bind(p);
    p.kill = (sig: string) => {
      killed.push(sig);
      kill(sig);
    };
  }
  return killed;
}

describe("issue 2567: a restart or move refused for the settings size leaves the agent running", () => {
  it("restart: the old session is not stopped, and the agent is not marked interrupted", async () => {
    const r = await running();
    const killed = tooLarge(r);
    const d = resolveAgentsDeps(r.deps);
    const e = await restartAgent(d, "planner", "north", "now").catch(
      (x: unknown) => x as Error,
    );
    expect((e as Error).message.startsWith(SETTINGS_TOO_LARGE)).toBe(true);
    expect(killed).toEqual([]);
    expect(await stateOf(r)).toBe("running");
    expect(readRecord(r.stateDir, "planner")!.restartFailed).toBeUndefined();
  }, 30_000);

  it("move: the old session is not stopped, and the agent stays in its project", async () => {
    const r = await running();
    const killed = tooLarge(r);
    const d = resolveAgentsDeps(r.deps);
    const e = await moveAgent(d, "planner", "north", "south", "now").catch(
      (x: unknown) => x as Error,
    );
    expect((e as Error).message.startsWith(SETTINGS_TOO_LARGE)).toBe(true);
    expect(killed).toEqual([]);
    expect(await stateOf(r)).toBe("running");
    expect(readRecord(r.stateDir, "planner")!.workspace).toBe("north");
  }, 30_000);

  it("move: only the destination's settings are too large, and the agent stays where it runs", async () => {
    const r = await running();
    const killed: string[] = [];
    for (const p of r.made) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        killed.push(sig);
        kill(sig);
      };
    }
    r.deps.workspaceServices = (ws) =>
      ws === "south"
        ? Array.from({ length: 6_000 }, (_, i) => ({
            address: `south/s${i}`,
            path: `/repos/${"x".repeat(80)}-${i}`,
          }))
        : [];
    const d = resolveAgentsDeps(r.deps);
    const e = await moveAgent(d, "planner", "north", "south", "now").catch(
      (x: unknown) => x as Error,
    );
    expect((e as Error).message.startsWith(SETTINGS_TOO_LARGE)).toBe(true);
    expect(killed).toEqual([]);
    expect(await stateOf(r)).toBe("running");
    expect(readRecord(r.stateDir, "planner")!.workspace).toBe("north");
  }, 30_000);
});
