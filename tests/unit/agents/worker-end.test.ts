import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { rotationInfo } from "../../../src/shared/agents/rotation.js";
import { setRotateValue } from "../../../src/shared/agents/rotate-settings.js";
import {
  resolveAgentsDeps,
  rotationTick,
} from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const PR = "https://github.com/acme/notes/pull/7";
const T0 = new Date("2026-11-10T12:00:00.000Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const rec = (r: Rig) => readRecord(r.stateDir, "planner")!;

async function started(r: Rig, standing = false): Promise<void> {
  const packs = path.join(r.dir, "personas");
  fs.mkdirSync(packs, { recursive: true });
  fs.writeFileSync(
    path.join(packs, "planner.md"),
    `---\nname: planner\nstanding: ${standing}\nden_hooks: true\n---\nYou plan.\n`,
  );
  r.config.personaPacks = ["personas"];
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
  r.deps.stopWaitMs = 2000;
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  for (const pty of r.made) {
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
  }
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r).session.id, Buffer.from("plan\r"));
  await settle();
  c.close();
}

function turn(r: Rig, o: { busy?: boolean; pr?: string } = {}): void {
  const dir = path.join(r.dir, "cc", "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  const lines = [
    ...(o.pr === "" ? [] : [{ type: "pr-link", prUrl: o.pr ?? PR }]),
    {
      type: "assistant",
      message: {
        stop_reason: o.busy ? "tool_use" : "end_turn",
        content: [{ type: "text", text: "ok" }],
      },
    },
  ];
  fs.writeFileSync(
    path.join(dir, `${rec(r).resumeToken}.jsonl`),
    lines.map((l) => JSON.stringify(l)).join("\n") + "\n",
  );
}

function github(state: string) {
  const asked: string[] = [];
  return {
    asked,
    prState: async (ref: string) => {
      asked.push(ref);
      return { state };
    },
  };
}

async function ticks(
  r: Rig,
  gh: ReturnType<typeof github>,
  ...mins: number[]
): Promise<string[]> {
  const kinds: string[] = [];
  for (const m of mins) {
    const events = await rotationTick(resolveAgentsDeps(r.deps), at(m), {
      prState: gh.prState,
      send: async () => true,
    });
    kinds.push(...events.map((e) => e.kind));
  }
  return kinds;
}

describe("a worker ends with its pull request", () => {
  it.each(["MERGED", "CLOSED"])(
    "stops once its pull request is %s and the grace has passed",
    async (state) => {
      const r = await rig();
      await started(r);
      turn(r);
      const gh = github(state);
      expect(await ticks(r, gh, 0, 5)).toEqual([]);
      expect(rec(r).stoppedAt).toBeUndefined();
      expect(await ticks(r, gh, 11)).toEqual(["ended"]);
      expect(rec(r).stoppedAt).toBeDefined();
      expect(rec(r).endedFor).toBe(PR);
      expect(gh.asked[0]).toBe(PR);
    },
  );

  it("keeps a worker whose pull request is open", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    expect(await ticks(r, github("OPEN"), 0, 11, 30)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("asks GitHub at most once per gap", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    const gh = github("OPEN");
    await ticks(r, gh, 0, 1, 2, 3);
    expect(gh.asked).toHaveLength(1);
  });

  it("never stops a worker in the middle of a turn", async () => {
    const r = await rig();
    await started(r);
    turn(r, { busy: true });
    expect(await ticks(r, github("MERGED"), 0, 11, 30)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("leaves a worker that opened no pull request", async () => {
    const r = await rig();
    await started(r);
    turn(r, { pr: "" });
    const gh = github("MERGED");
    expect(await ticks(r, gh, 0, 11)).toEqual([]);
    expect(gh.asked).toEqual([]);
  });

  it("leaves a standing agent", async () => {
    const r = await rig();
    await started(r, true);
    turn(r);
    expect(await ticks(r, github("MERGED"), 0, 11)).not.toContain("ended");
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("leaves a worker when on_pr_merged is off", async () => {
    const r = await rig();
    await started(r);
    setRotateValue(r.stateDir, "install", undefined, "on_pr_merged", false);
    turn(r);
    expect(await ticks(r, github("MERGED"), 0, 11)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("does not end again a worker the person brought back", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    const gh = github("MERGED");
    await ticks(r, gh, 0, 11);
    expect(await cmdAgents(["resume", "planner"], r.deps)).toBe(0);
    await settle();
    turn(r);
    expect(await ticks(r, gh, 20, 40)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("does not hand a merged worker over to a successor", async () => {
    const r = await rig();
    await started(r);
    turn(r, { pr: "" });
    writeRecord(r.stateDir, {
      ...rec(r),
      outcome: { prOpened: PR, prMerged: true },
    });
    const info = rotationInfo(r.stateDir, rec(r), {
      afterCompactions: 3,
      onDue: "auto",
      onPrMerged: true,
      standing: false,
    });
    expect(info?.due).toBeUndefined();
  });
});
