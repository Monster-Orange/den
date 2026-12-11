import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  disposeWorkspaceAgents,
  resolveAgentsDeps,
  workspaceAgents,
} from "../../../src/agents/agent-ops.js";
import { lockAgent } from "../../../src/agents/lifecycle-cli.js";
import { listedSessions } from "../../../src/sessions/session-routes.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);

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

function idle(r: Rig, token: string): void {
  const claude = path.join(r.dir, "claude-config");
  const dir = path.join(claude, "projects", "-work");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${token}.jsonl`);
  fs.writeFileSync(
    file,
    [
      { type: "user", cwd: r.wsDir("north"), message: { content: "Plan" } },
      {
        type: "assistant",
        message: {
          stop_reason: "end_turn",
          content: [{ type: "text", text: "Done." }],
        },
      },
    ]
      .map((x) => JSON.stringify(x))
      .join("\n") + "\n",
  );
  const t = new Date(Date.now() - 60_000);
  fs.utimesSync(file, t, t);
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
}

async function twoAgents(): Promise<Rig> {
  const r = await rig();
  endOnTerm(r);
  expect(await agents(r, "start", "-w", "north", "--persona", "planner")).toBe(
    0,
  );
  idle(r, readRecord(r.stateDir, "planner")!.resumeToken!);
  writeRecord(r.stateDir, {
    id: "reviewer",
    persona: "reviewer",
    runtime: "den-claude",
    workspace: "north",
    cwd: r.wsDir("north"),
    session: { backend: "den-pty", id: "gone-reviewer" },
    sessionName: "acme-north:reviewer",
    startedAt: "2026-11-06T09:30:00.000Z",
    stoppedAt: "2026-11-06T10:30:00.000Z",
  });
  return r;
}

describe("D71: a workspace delete and its agents", () => {
  it("lists them, running or not", async () => {
    const r = await twoAgents();
    const d = resolveAgentsDeps(r.deps);
    expect(
      (await workspaceAgents(d, "north")).map((a) => [a.id, a.running]).sort(),
    ).toEqual([
      ["planner", true],
      ["reviewer", false],
    ]);
    expect(await workspaceAgents(d, "south")).toEqual([]);
  });

  it("no choice: refused (409 has_agents), naming them; nothing changes", async () => {
    const r = await twoAgents();
    const d = resolveAgentsDeps(r.deps);
    await expect(
      disposeWorkspaceAgents(d, "north", undefined),
    ).rejects.toMatchObject({
      status: 409,
      code: "has_agents",
      message: expect.stringMatching(/2 agents \(planner, reviewer\)/),
    });
    expect(readRecord(r.stateDir, "planner")?.workspace).toBe("north");
    expect(await disposeWorkspaceAgents(d, "south", undefined)).toEqual({
      stopped: [],
      moved: [],
    });
  });

  it("stop: the running one stops, both are removed", async () => {
    const r = await twoAgents();
    const d = resolveAgentsDeps(r.deps);
    const out = await disposeWorkspaceAgents(d, "north", "stop");
    expect(out.stopped).toEqual(["planner"]);
    expect(r.made[0].signals.length).toBeGreaterThan(0);
    expect(readRecord(r.stateDir, "planner")).toBeNull();
    expect(readRecord(r.stateDir, "reviewer")).toBeNull();
  });

  it("move: the stopped one at once, the running one once its turn ends; same conversation", async () => {
    const r = await twoAgents();
    r.deps.hub = async () => {
      await new Promise((res) => setTimeout(res, 200));
      return null;
    };
    const d = resolveAgentsDeps(r.deps);
    const token = readRecord(r.stateDir, "planner")!.resumeToken!;
    const resumed = new Promise<void>((res) => {
      const push = r.made.push.bind(r.made);
      r.made.push = (...ps) => {
        const n = push(...ps);
        res();
        return n;
      };
    });
    const out = await disposeWorkspaceAgents(d, "north", "move", "south");
    expect(out.moved).toEqual(
      expect.arrayContaining([
        { id: "reviewer", pending: false },
        { id: "planner", pending: true },
      ]),
    );
    expect(readRecord(r.stateDir, "reviewer")?.workspace).toBe("south");
    await resumed;
    await lockAgent(d, "planner", async () => {});
    expect(readRecord(r.stateDir, "planner")).toMatchObject({
      workspace: "south",
      resumeToken: token,
    });
    expect(r.made.map((m) => m.args.slice(0, 2))).toEqual([
      ["--session-id", token],
      ["--resume", token],
    ]);
    await cleanupRigs();
    await settle(600);
    expect(fs.existsSync(r.dir)).toBe(false);
  });

  it("move: refused to the same workspace, or one that doesn't exist", async () => {
    const r = await twoAgents();
    const d = resolveAgentsDeps(r.deps);
    await expect(disposeWorkspaceAgents(d, "north", "move")).rejects.toThrow(
      /give the project/,
    );
    await expect(
      disposeWorkspaceAgents(d, "north", "move", "north"),
    ).rejects.toThrow(/another project/);
    await expect(
      disposeWorkspaceAgents(d, "north", "move", "nowhere"),
    ).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("D71: an agent whose workspace is gone", () => {
  it("is listed, marked orphan, and moves like any other", async () => {
    const r = await rig();
    writeRecord(r.stateDir, {
      id: "stray",
      persona: "planner",
      runtime: "den-claude",
      workspace: "gone",
      cwd: r.wsDir("north"),
      session: { backend: "den-pty", id: "gone-stray" },
      sessionName: "acme-gone:stray",
      startedAt: "2026-11-06T09:30:00.000Z",
      stoppedAt: "2026-11-06T10:30:00.000Z",
    });
    const base = {
      stateDir: () => r.stateDir,
      dist: () => "acme",
      activeWorkspaces: () => ["north", "south"],
    };
    expect(
      listedSessions([], base).find((x) => x.agent === "stray"),
    ).toBeUndefined();
    const row = listedSessions([], {
      ...base,
      workspaceExists: (ws: string) => ws === "north" || ws === "south",
    }).find((x) => x.agent === "stray");
    expect(row).toMatchObject({ workspace: "gone", orphan: true });
    expect(await agents(r, "move", "stray", "-w", "south")).toBe(0);
    expect(readRecord(r.stateDir, "stray")?.workspace).toBe("south");
  });
});

describe("#57: an agent whose record names its project by a pre-D70 key", () => {
  it("follows the project to its slug, once; it isn't an orphan", async () => {
    const r = await rig();
    const rec = (id: string, workspace: string) =>
      writeRecord(r.stateDir, {
        id,
        persona: "planner",
        runtime: "den-claude",
        workspace,
        project: workspace,
        cwd: r.wsDir("north"),
        session: { backend: "den-pty", id: `x-${id}` },
        sessionName: `acme-x:${id}`,
        startedAt: "2026-11-06T09:30:00.000Z",
        stoppedAt: "2026-11-06T10:30:00.000Z",
      });
    rec("designer", "den hub");
    rec("stray", "gone");
    const projects = {
      north: { services: {} },
      "den-hub": { name: "den hub", services: {} },
    };
    const rows = listedSessions([], {
      stateDir: () => r.stateDir,
      dist: () => "acme",
      activeWorkspaces: () => ["north", "den-hub"],
      workspaceExists: (ws: string) => ws in projects,
      workspaces: () => projects,
    });
    expect(rows.find((x) => x.agent === "designer")).toMatchObject({
      workspace: "den-hub",
    });
    expect(rows.find((x) => x.agent === "designer")?.orphan).toBeUndefined();
    expect(readRecord(r.stateDir, "designer")).toMatchObject({
      workspace: "den-hub",
      project: "den-hub",
      sessionName: "acme-x:designer",
    });
    expect(rows.find((x) => x.agent === "stray")).toMatchObject({
      workspace: "gone",
      orphan: true,
    });
    expect(readRecord(r.stateDir, "stray")?.workspace).toBe("gone");
  });
});
