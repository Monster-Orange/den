import { afterEach, describe, expect, it } from "@jest/globals";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { readPocs } from "../../../src/shared/agents/standing.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);

async function two(): Promise<Rig> {
  const r = await rig();
  for (const id of ["be-dev", "planner"])
    expect(await agents(r, "start", "-w", "north", "--persona", id)).toBe(0);
  return r;
}

describe("agents poc (issue 2435)", () => {
  it("sets the project's one point of contact, and --none clears it", async () => {
    const r = await two();
    expect(await agents(r, "poc", "planner", "-w", "north")).toBe(0);
    expect(readPocs(r.stateDir)).toEqual({ north: "planner" });
    expect(await agents(r, "poc", "--none", "-w", "north")).toBe(0);
    expect(readPocs(r.stateDir)).toEqual({});
  });

  it("refuses an agent that is not standing", async () => {
    const r = await two();
    expect(await agents(r, "poc", "be-dev", "-w", "north")).toBe(1);
    expect(readPocs(r.stateDir)).toEqual({});
  });
});
