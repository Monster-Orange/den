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
