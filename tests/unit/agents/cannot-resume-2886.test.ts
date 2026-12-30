import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  resolveAgentsDeps,
  resumeAgent,
  startAgent,
} from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { resetInteractivePath } from "../../../src/shared/agents/runtime-search.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(() => {
  resetInteractivePath();
  return cleanupRigs();
});

const record = (r: Rig) =>
  JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { cannotResume?: { at: string; why: string } };

async function stopped(r: Rig): Promise<void> {
  resetInteractivePath();
  await startAgent(resolveAgentsDeps(r.deps), {
    workspace: "north",
    persona: "planner",
  });
  expect(await cmdAgents(["stop", "planner"], r.deps)).toBe(0);
  r.made[0]!.exit(0);
  await settle();
}

const resume = (r: Rig) =>
  resumeAgent(resolveAgentsDeps(r.deps), "planner").then(
    () => "resumed",
    () => "refused",
  );

describe("issue 2886: a resume refused because the runtime is gone", () => {
  it("is marked on the record, and unmarked once a resume works", async () => {
    const r = await rig();
    await stopped(r);
    expect(record(r).cannotResume).toBeUndefined();
    const script = fs.readFileSync(r.claude, "utf-8");
    fs.rmSync(r.claude);
    expect(await resume(r)).toBe("refused");
    expect(record(r).cannotResume?.why).toEqual(expect.any(String));
    fs.writeFileSync(r.claude, script, { mode: 0o755 });
    expect(await resume(r)).toBe("resumed");
    expect(record(r).cannotResume).toBeUndefined();
  });

  it("is not marked when Den couldn't read the shell's PATH", async () => {
    const r = await rig();
    await stopped(r);
    resetInteractivePath();
    r.deps.env = { ...r.deps.env, DEN_LOGIN_SHELL: "/usr/bin/false" };
    fs.rmSync(r.claude);
    expect(await resume(r)).toBe("refused");
    expect(record(r).cannotResume).toBeUndefined();
  });

  it("is not marked when the session backend is unavailable", async () => {
    const r = await rig();
    await stopped(r);
    r.deps.pty = () => ({ available: false, reason: "busy" });
    expect(await resume(r)).toBe("refused");
    expect(record(r).cannotResume).toBeUndefined();
  });
});
