import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

function binds(on: string): { bound: boolean; oks: (boolean | null)[] } {
  const js = `
    const g = await import("./gate/249.mjs");
    let bound = false, there = true, state = "running";
    const did = (what) => { if (what === ${JSON.stringify(on)}) bound = true; };
    const agent = {
      exit: async () => did("inbox"),
      line: (t) => { if (/^\\/hubmcp \\S+/.test(t)) did("hub"); },
      stop: async () => { state = "stopped"; },
      state: () => state,
      remove: () => { there = false; return { code: 0 }; },
    };
    const ctx = {
      agent: () => agent,
      api: async () => ({ sessions: there ? [{ agent: "gate-249-bound", hubBound: bound }] : [] }),
      listBed: async () => (there && bound ? ["gate-249-bound.json"] : []),
      until: async (f) => ((await f()) ? 1 : null),
    };
    const r = await g.run(ctx, { connected: true, start: 0, runMs: 1 });
    console.log(JSON.stringify({ bound, oks: g.expect(r).map((x) => x.ok) }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 30_000,
  });
  if (r.status !== 0) throw new Error(r.stderr || `exit ${r.status}`);
  return JSON.parse(r.stdout.trim().split("\n").pop()!);
}

describe("live check 249: its agent calls Hub itself", () => {
  it("passes on a Den that answers the inbox read and binds on a Hub call", () => {
    expect(binds("hub")).toEqual({ bound: true, oks: [true, true, null] });
  });

  it("fails on a Den that never binds the agent", () => {
    expect(binds("never")).toEqual({ bound: false, oks: [false, false, null] });
  });
});

type HubSays = {
  approve?: string;
  source?: string | null;
  refuse?: string;
  fixture?: boolean;
};

function approves(hub: HubSays) {
  const js = `
    const says = ${JSON.stringify(hub)};
    const g = await import("./gate/249.mjs");
    const logs = {}, calls = [], listed = [];
    let there = true, seq = 0;
    const text = (id, tool) => {
      if (tool === "hub_whoami") return '{"install": "test-install"}';
      if (tool === "hub_artifact_create") return '{"artifact": {"slug": "gate-doc"}}';
      if (tool === "hub_artifact_approve")
        return says.approve ?? (listed.includes(id) ? '{"approved": {"version": 1}}' : '{"held": "h1"}');
      return JSON.stringify({ artifact: {
        approval_source: says.source === undefined ? "agent" : says.source,
        approved_current: says.source !== null } });
    };
    const agent = (id) => ({
      exit: async () => {},
      start: () => ({ code: 0 }),
      running: async () => 1,
      line: (t) => {
        const [, tool, args] = /^\\/hubmcp (\\S+) (.*)$/.exec(t);
        JSON.parse(args);
        calls.push([id, tool]);
        (logs[id] ??= []).push({ n: seq++, v: { tool, status: 200,
          isError: says.refuse === tool, text: text(id, tool) } });
      },
      stop: async () => {},
      state: () => "stopped",
      remove: () => { if (id === "gate-249-bound") there = false; return { code: 0 }; },
    });
    const ctx = {
      agent,
      stubLog: (id) => logs[id] ?? [],
      hub: says.fixture === false ? {} : { approver: async (a) => {
        if (a.install !== "test-install") throw new Error("wrong install");
        listed.push(a.agentKey);
      } },
      api: async () => ({ sessions: there ? [{ agent: "gate-249-bound", hubBound: true }] : [] }),
      listBed: async () => (there ? ["gate-249-bound.json"] : []),
      until: async (f) => ((await f()) ? 1 : null),
    };
    const r = await g.run(ctx, { connected: true, start: 0, runMs: 1 });
    const c = g.expect(r);
    console.log(JSON.stringify({ others: [c[0].ok, c[1].ok], ok: c[2].ok, skip: c[2].skip ?? null, detail: c[2].detail, calls }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf-8",
    timeout: 30_000,
  });
  if (r.status !== 0) throw new Error(r.stderr || `exit ${r.status}`);
  return JSON.parse(r.stdout.trim().split("\n").pop()!);
}

describe("live check 249: an agent approves another agent's doc on Hub", () => {
  it("passes when Hub records the approval as an agent's", () => {
    const r = approves({});
    expect(r).toMatchObject({ others: [true, true], ok: true, skip: null });
    expect(r.calls).toContainEqual(["gate-249-author", "hub_artifact_create"]);
    expect(r.calls).toContainEqual(["gate-249-bound", "hub_artifact_approve"]);
  });

  it("fails when Hub holds the approval for a person", () => {
    expect(approves({ approve: '{"held": "h1"}' }).ok).toBe(false);
  });

  it("fails when Hub records it as a person's, or not at all", () => {
    expect(approves({ source: "person" }).ok).toBe(false);
    expect(approves({ source: null }).ok).toBe(false);
  });

  it("fails, and says at which step, when Hub refuses a call", () => {
    const r = approves({ refuse: "hub_artifact_approve" });
    expect(r).toMatchObject({ others: [true, true], ok: false });
    expect(r.detail).toMatch(/^approve: /);
  });

  it("is not run, never passed, on a test Hub that can't list an approver", () => {
    expect(approves({ fixture: false })).toMatchObject({
      others: [true, true],
      ok: null,
      skip: "needs-hub-approver-fixture",
    });
  });
});
