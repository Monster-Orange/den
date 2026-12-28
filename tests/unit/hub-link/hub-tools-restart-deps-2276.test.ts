import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { toolsRestartDeps } from "../../../src/hub-link/hub-tools-service.js";
import {
  noteHubMcpAnswer,
  noteHubMcpInit,
  noteHubMcpProof,
} from "../../../src/shared/agents/hub-mcp-connect.js";

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2276-deps-"));
afterAll(() => fs.rmSync(stateDir, { recursive: true, force: true }));

function record(id: string) {
  fs.mkdirSync(path.join(stateDir, "agents"), { recursive: true });
  fs.writeFileSync(
    path.join(stateDir, "agents", `${id}.json`),
    JSON.stringify({
      v: 1,
      id,
      workspace: "north",
      persona: "planner",
      runtime: "claude",
      startedAt: "2026-01-01T00:00:00.000Z",
      session: { kind: "host", id: `s-${id}` },
    }),
  );
}

function deps() {
  const jobs: { id: string; why: string; run: () => Promise<unknown> }[] = [];
  const restarted: string[] = [];
  const d = toolsRestartDeps(
    stateDir,
    {
      add: async (job) => {
        jobs.push(job);
      },
    },
    async (id) => {
      restarted.push(id);
    },
  );
  return { d, jobs, restarted };
}

describe("issue 2276: what Den's tools watch restarts with", () => {
  it("an agent whose Hub connect failed since it started is missing the tools; one with no failure isn't", () => {
    record("late");
    record("fine");
    noteHubMcpInit(stateDir, "late", { ok: false, error: "hub (502)" });
    const { d } = deps();
    expect([
      d.missing!("late"),
      d.missing!("fine"),
      d.missing!("gone"),
    ]).toEqual([true, false, false]);
  });

  it("a tool call that fails later does not undo that the agent loaded the tools at this launch", () => {
    const launched = "2026-01-01T00:00:00.000Z";
    record("used");
    noteHubMcpProof(stateDir, "used");
    noteHubMcpAnswer(stateDir, "used", { ok: false, error: "hub (502)" });
    const { d } = deps();
    expect([
      d.loadedSince!("used", launched),
      d.loadedSince!("used", "2999-01-01T00:00:00.000Z"),
    ]).toEqual([true, false]);
  });

  it("the queued restart runs only if still needed when its turn comes", async () => {
    const { d, jobs, restarted } = deps();
    let needed = true;
    await d.restart("a", () => needed);
    await d.restart("b", () => needed);
    expect(jobs.map((j) => [j.id, j.why])).toEqual([
      ["a", "hub-tools"],
      ["b", "hub-tools"],
    ]);
    await jobs[0].run();
    needed = false;
    await jobs[1].run();
    expect(restarted).toEqual(["a"]);
  });

  it("an agent loaded Hub's tools since a launch when Hub answered its connect after that launch and nothing failed", () => {
    for (const id of ["ok", "failed", "never", "before"]) record(id);
    noteHubMcpInit(stateDir, "ok", { ok: true });
    noteHubMcpInit(stateDir, "failed", { ok: false, error: "hub (502)" });
    noteHubMcpInit(stateDir, "before", { ok: true });
    const { d } = deps();
    const since = "2026-01-01T00:00:00.000Z";
    expect([
      d.loadedSince!("ok", since),
      d.loadedSince!("failed", since),
      d.loadedSince!("never", since),
      d.loadedSince!("before", "2999-01-01T00:00:00.000Z"),
      d.loadedSince!("gone", since),
    ]).toEqual([true, false, false, false, false]);
  });
});
