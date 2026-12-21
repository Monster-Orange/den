import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  resolveAgentsDeps,
  rotationOf,
  stopAgent,
} from "../../../src/agents/agent-ops.js";
import {
  startServerAgent,
  type ServerAgentDeps,
} from "../../../src/ui/cli/server-agent-ops.js";
import {
  SERVER_AGENT_ID,
  SERVER_SCOPE,
} from "../../../src/shared/agents/server-agent.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import {
  noteCompaction,
  readRotation,
} from "../../../src/shared/agents/rotation.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const server = {
  title: () => "Acme",
  fresh: () => false,
  readSetting: () => undefined,
  saveSetting: () => undefined,
  readModel: () => undefined,
  saveModel: () => undefined,
  root: () => "/home/x/acme",
} satisfies ServerAgentDeps;

describe("opening a stopped server agent whose rotation is ready (2859)", () => {
  it("resumes it, and leaves the rotation ready with its handoff in place", async () => {
    const r = await rig();
    const d = () => resolveAgentsDeps(r.deps);
    await startServerAgent(d(), {}, server);
    const files = path.join(r.stateDir, "agent-files", SERVER_AGENT_ID);
    const rec0 = readRecord(r.stateDir, SERVER_AGENT_ID)!;
    const cc = path.join(r.dir, "claude-config");
    const dir = path.join(
      cc,
      "projects",
      rec0.cwd.replace(/[^A-Za-z0-9]/g, "-"),
    );
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${rec0.resumeToken}.jsonl`), "{}\n");
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cc };
    const after = readRotation(files)!.after;
    for (let i = 0; i < 3; i++)
      noteCompaction(
        files,
        { session_id: rec0.resumeToken!, trigger: "auto" },
        after,
      );
    fs.writeFileSync(path.join(files, "handoff.md"), GOOD_HANDOFF);
    await stopAgent(d(), SERVER_AGENT_ID, SERVER_SCOPE);
    r.made[r.made.length - 1].exit(0);
    await settle();
    expect(rotationOf(d(), readRecord(r.stateDir, SERVER_AGENT_ID)!)?.ready).toBe(
      true,
    );
    const back = await startServerAgent(d(), {}, server);
    expect(back.how).toBe("resumed");
    expect(
      rotationOf(d(), readRecord(r.stateDir, SERVER_AGENT_ID)!)?.ready,
    ).toBe(true);
    expect(fs.existsSync(path.join(files, "handoff.md"))).toBe(true);
  });
});
