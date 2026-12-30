import { afterEach, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  restartMany,
  resolveAgentsDeps,
  type RestartOutcome,
} from "../../../src/agents/agent-ops.js";
import { refreshAfterUpdate } from "../../../src/agents/update-refresh.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { readAgentsConfig } from "../../../src/shared/den-config.js";
import { agentsLimitsData } from "../../../src/shared/agents-limits-data.js";
import { engineVersion } from "../../../src/shared/paths.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { RestartLive } from "../../../src/ui/server/restart-live.js";
import { cleanupRigsAfter, rig, settle, type Rig } from "./helpers/rig.js";

const inFlight: (() => Promise<void>)[] = [];
const restartsOver = async () => {
  await Promise.all(inFlight.map((over) => over()));
};
const cleanup = async () => {
  await restartsOver();
  await cleanupRigsAfter(restartsOver);
  inFlight.length = 0;
};

afterEach(cleanup, 30_000);

const NOW = engineVersion()!;
const OLD = "0.0.1-old";
const REFRESHED = "bell.m.agentsRefreshed";
const ASKING = "bell.m.agentsRefreshedAsking";

const SHELL = (cmd: string) =>
  `/bin/zsh -c source /home/x/.claude/shell-snapshots/snapshot-zsh-1-ab.sh && eval '${cmd}' \\< /dev/null && pwd -P >| /tmp/claude-1-cwd`;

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

function transcript(r: Rig, token: string, ended: boolean): string {
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${token}.jsonl`);
  const lines: unknown[] = [
    { type: "user", cwd: r.wsDir("north"), message: { content: "Go" } },
  ];
  if (ended)
    lines.push({
      type: "assistant",
      message: {
        model: "opus",
        stop_reason: "end_turn",
        content: [{ type: "text", text: "Done." }],
      },
    });
  fs.writeFileSync(file, lines.map((x) => JSON.stringify(x)).join("\n") + "\n");
  if (ended) {
    const t = new Date(Date.now() - 60_000);
    fs.utimesSync(file, t, t);
  }
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
  return file;
}

function updateState(stateDir: string, state: string, to = NOW): void {
  const dir = path.join(stateDir, "server-agent", "update");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "state.json"),
    JSON.stringify({ state, from: OLD, to, at: new Date().toISOString() }),
  );
}

const age = (r: Rig, v = OLD) => {
  const rec = readRecord(r.stateDir, "planner")!;
  writeRecord(r.stateDir, { ...rec, denVersion: v });
};

let stages: string[] = [];
let stageStart = 0;
const stage = (name: string) =>
  stages.push(`${name} ${Date.now() - stageStart}ms`);

async function started(o: { ended?: boolean } = {}) {
  stages = [];
  stageStart = Date.now();
  const r = await rig();
  stage("rig");
  endOnTerm(r);
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  stage("start");
  await settle();
  const token = readRecord(r.stateDir, "planner")!.resumeToken!;
  const file = transcript(r, token, o.ended ?? true);
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  const pid = (await c.list()).find((x) => !x.exited)!.pid;
  c.close();
  const job = { on: false };
  r.deps.processes = () =>
    job.on
      ? [{ pid: pid + 2, ppid: pid, secs: 720, command: SHELL("npm run dev") }]
      : [];
  const store = new NotificationStore(r.stateDir);
  const live = new RestartLive({ store });
  const done: RestartOutcome[] = [];
  const runs: Promise<unknown>[] = [];
  inFlight.push(async () => {
    await Promise.race([
      Promise.allSettled(runs),
      new Promise((x) => setTimeout(x, 5_000).unref()),
    ]);
    await until(() => !live.restarting());
  });
  const refresh = (more: Record<string, unknown>) =>
    refreshAfterUpdate(resolveAgentsDeps(r.deps), {
      live,
      store,
      pollMs: 20,
      slot: async () => () => undefined,
      onDone: (x: RestartOutcome) => done.push(x),
      readiness: async () => "ready",
      ...more,
    });
  const run = (more: Record<string, unknown> = {}) => {
    const p = refresh(more);
    runs.push(p);
    return p;
  };
  const notes = (key: string) => store.list().filter((n) => n.msg?.key === key);
  return { r, token, file, job, store, live, done, run, notes };
}

const until = async (ok: () => boolean, ms = 5_000) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((x) => setTimeout(x, 20));
};

beforeAll(async () => {
  const t = await started();
  age(t.r);
  updateState(t.r.stateDir, "good");
  await t.run();
  stage("run");
  await until(() => t.done.length > 0, 60_000);
  stage("restarted");
  if (Date.now() - stageStart > 5_000)
    process.stderr.write(`first restart was slow: ${stages.join(", ")}\n`);
  expect(t.done.map((x) => x.outcome)).toEqual(["restarted"]);
  await cleanup();
}, 90_000);

describe("issue 390: after a good update, agents on older Den tools restart at idle", () => {
  it("an idle one restarts once, and the bell names it", async () => {
    const t = await started();
    age(t.r);
    updateState(t.r.stateDir, "good");
    const first = await t.run();
    expect(first.did).toBe("ran");
    await until(() => t.done.length > 0);
    expect(t.done.map((x) => [x.id, x.outcome])).toEqual([
      ["planner", "restarted"],
    ]);
    expect(t.r.made).toHaveLength(2);
    expect(readRecord(t.r.stateDir, "planner")?.denVersion).toBe(NOW);
    expect(t.notes(REFRESHED).map((n) => n.msg?.vars)).toEqual([
      { ids: "planner", n: 1, v: NOW },
    ]);
    const again = await t.run();
    expect(again.plan).toEqual([]);
    await settle();
    expect(t.r.made).toHaveLength(2);
  });

  it("a busy one waits for its turn to end", async () => {
    const t = await started({ ended: false });
    age(t.r);
    updateState(t.r.stateDir, "good");
    const res = await t.run();
    expect(res.plan.map((p) => p.state)).toEqual(["turn"]);
    await new Promise((x) => setTimeout(x, 200));
    expect(t.r.made).toHaveLength(1);
    expect(t.r.made[0].signals).toEqual([]);
    transcript(t.r, t.token, true);
    await until(() => t.done.length > 0);
    expect(t.done[0]?.outcome).toBe("restarted");
    expect(t.r.made).toHaveLength(2);
  });

  it("issue 3334: one on a dialog is named as needing an answer, not restarted", async () => {
    const t = await started();
    for (const id of ["second", "third"]) {
      expect(
        await cmdAgents(
          ["start", "-w", "north", "--persona", "planner", "--id", id],
          t.r.deps,
        ),
      ).toBe(0);
      await settle();
      transcript(t.r, readRecord(t.r.stateDir, id)!.resumeToken!, true);
    }
    for (const id of ["planner", "second", "third"]) {
      const rec = readRecord(t.r.stateDir, id)!;
      writeRecord(t.r.stateDir, { ...rec, denVersion: OLD });
    }
    updateState(t.r.stateDir, "good");
    let looked = 0;
    await t.run({
      readiness: async (id: string) =>
        id === "second" ? "dialog" : looked++ ? "ready" : "starting",
    });
    await until(() => t.done.length === 3);
    await until(() => t.notes(ASKING).length > 0);
    await until(() =>
      t.notes(ASKING).some((n) => String(n.msg?.vars?.ids).includes(", ")),
    );
    const vars = t.notes(ASKING).at(-1)!.msg!.vars!;
    expect(String(vars.ids).split(", ").sort()).toEqual(["planner", "third"]);
    expect(vars).toMatchObject({ waiting: "second", n: 2, v: NOW });
    expect(
      t.notes(REFRESHED).map((n) => String(n.msg?.vars?.ids)),
    ).not.toContain("second");
  }, 60_000);

  it("with the setting off, none restart", async () => {
    const t = await started();
    age(t.r);
    updateState(t.r.stateDir, "good");
    t.r.config.restartAfterUpdate = false;
    expect(await t.run()).toEqual({ did: "off", plan: [] });
    await settle();
    expect(t.r.made).toHaveLength(1);
  });

  it("one already on this Den's tools isn't restarted", async () => {
    const t = await started();
    updateState(t.r.stateDir, "good");
    expect((await t.run()).plan).toEqual([]);
    await settle();
    expect(t.r.made).toHaveLength(1);
    expect(t.notes(REFRESHED)).toEqual([]);
  });

  it("no good update to this Den recorded: nothing restarts", async () => {
    const t = await started();
    age(t.r);
    expect((await t.run()).did).toBe("no_update");
    updateState(t.r.stateDir, "rolled_back");
    expect((await t.run()).did).toBe("no_update");
    updateState(t.r.stateDir, "good", "0.0.2-other");
    expect((await t.run()).did).toBe("no_update");
    await settle();
    expect(t.r.made).toHaveLength(1);
  });

  it("an update still being watched: it waits for 'good', then restarts", async () => {
    const t = await started();
    age(t.r);
    updateState(t.r.stateDir, "watching");
    const p = t.run();
    await new Promise((x) => setTimeout(x, 150));
    expect(t.r.made).toHaveLength(1);
    updateState(t.r.stateDir, "good");
    expect((await p).did).toBe("ran");
    await until(() => t.done.length > 0);
    expect(t.r.made).toHaveLength(2);
  });

  it("a background shell: not cut, and the bell says why", async () => {
    const t = await started();
    age(t.r);
    updateState(t.r.stateDir, "good");
    t.job.on = true;
    expect((await t.run()).plan.map((p) => p.state)).toEqual(["job"]);
    await settle();
    expect(t.r.made).toHaveLength(1);
    expect(t.notes("bell.m.rsJob").map((n) => n.msg?.vars)).toEqual([
      { id: "planner", cmd: "npm run dev", min: 12 },
    ]);
  });

  it("Den can't tell when its turn ends: the bell says so", async () => {
    const t = await started();
    age(t.r);
    updateState(t.r.stateDir, "good");
    t.r.deps.env = {
      ...t.r.deps.env,
      CLAUDE_CONFIG_DIR: path.join(t.r.dir, "none"),
    };
    expect((await t.run()).plan.map((p) => p.state)).toEqual(["unknown"]);
    expect(t.notes("bell.m.rsUnknown").map((n) => n.msg?.vars)).toEqual([
      { id: "planner" },
    ]);
  });
});

describe("issue 390: a running background subagent counts as working", () => {
  const ID = "a1f0c0ffee0000001";
  const FIX = path.resolve(
    __dirname,
    "../../fixtures/claude-helpers/real-shape",
  );

  function helper(file: string): string {
    const sub = path.join(file.replace(/\.jsonl$/, ""), "subagents");
    fs.mkdirSync(sub, { recursive: true });
    const meta = JSON.parse(
      fs.readFileSync(path.join(FIX, `agent-${ID}.meta.json`), "utf-8"),
    ) as object;
    fs.writeFileSync(
      path.join(sub, `agent-${ID}.meta.json`),
      JSON.stringify({ ...meta, finished: false }),
    );
    const lines = fs
      .readFileSync(path.join(FIX, `agent-${ID}.jsonl`), "utf-8")
      .split("\n")
      .filter(Boolean)
      .slice(0, -2)
      .map((l) =>
        JSON.stringify({
          ...(JSON.parse(l) as object),
          timestamp: new Date().toISOString(),
        }),
      );
    const out = path.join(sub, `agent-${ID}.jsonl`);
    fs.writeFileSync(out, lines.join("\n") + "\n");
    return out;
  }

  it("the refresh waits for it", async () => {
    const t = await started();
    age(t.r);
    updateState(t.r.stateDir, "good");
    const h = helper(t.file);
    expect((await t.run()).plan.map((p) => p.state)).toEqual(["turn"]);
    await new Promise((x) => setTimeout(x, 200));
    expect(t.r.made).toHaveLength(1);
    fs.rmSync(path.dirname(h), { recursive: true });
    await until(() => t.done.length > 0);
    expect(t.done[0]?.outcome).toBe("restarted");
  });

  it("a restart a person asked for is unchanged: it doesn't wait", async () => {
    const t = await started();
    helper(t.file);
    const plan = await restartMany(
      resolveAgentsDeps(t.r.deps),
      [{ id: "planner", workspace: "north" }],
      { pollMs: 20, onDone: (x) => t.done.push(x) },
    );
    expect(plan.map((p) => p.state)).toEqual(["now"]);
    await until(() => t.done.length > 0);
  });
});

describe("issue 390: the setting agents.restart_after_update", () => {
  const yml = (v?: unknown) =>
    ({ agents: v === undefined ? {} : { restart_after_update: v } }) as never;
  const none = {} as never;

  it("is on by default, takes true or false, and Settings reads it", () => {
    expect(readAgentsConfig(yml(), none).restartAfterUpdate).toBe(true);
    expect(readAgentsConfig(yml(false), none).restartAfterUpdate).toBe(false);
    expect(() => readAgentsConfig(yml("no"), none)).toThrow(
      /agents\.restart_after_update/,
    );
    expect(
      agentsLimitsData({ agents: { restart_after_update: false } } as never)
        ?.restart_after_update,
    ).toBe(false);
  });
});
