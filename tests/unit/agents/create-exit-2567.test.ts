import { afterEach, describe, expect, it } from "@jest/globals";
import {
  createAgent,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

function exitsAs(r: Rig, code: number, said: string): void {
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps)
      setTimeout(() => {
        p.emit(said);
        p.exit(code);
      }, 20);
    return push(...ps);
  };
}

describe("agent_create when the session exits at once (issue 2567)", () => {
  it("answers not ok, with the code, the id, the exit code and what it printed", async () => {
    const r = await rig();
    r.deps.exitWatchMs = 2_000;
    exitsAs(r, 1, "Settings file exceeds the 2MiB limit\r\n");
    const out = await createAgent(resolveAgentsDeps(r.deps), {
      project: "north",
      persona: "planner",
    });
    expect(out).toMatchObject({
      ok: false,
      code: "exited_at_once",
      id: "planner",
      exitCode: 1,
      tail: ["Settings file exceeds the 2MiB limit"],
    });
  }, 20_000);
});
