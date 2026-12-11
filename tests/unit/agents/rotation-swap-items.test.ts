import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { agentInputState } from "../../../src/agents/input-cli.js";
import { resolveAgentsDeps } from "../../../src/agents/deps-cli.js";
import { relaunchAgent } from "../../../src/agents/relaunch-cli.js";
import { noteCompaction } from "../../../src/shared/agents/rotation.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { cleanupRigs, rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

describe("an item addressed to an agent while its session is swapped (issue 2435)", () => {
  it("never finds the agent missing, so it is held for the new session", async () => {
    const r = await rig();
    r.config.agents = { "be-dev": { grants: ["south"] } };
    const agents = (...args: string[]) => cmdAgents(args, r.deps);
    expect(await agents("start", "-w", "north", "--persona", "be-dev")).toBe(0);
    const files = path.join(r.stateDir, "agent-files", "be-dev");
    const token = readRecord(r.stateDir, "be-dev")!.resumeToken!;
    for (let i = 0; i < 3; i++)
      noteCompaction(files, { session_id: token, trigger: "auto" }, 3);
    fs.writeFileSync(path.join(files, "handoff.md"), GOOD_HANDOFF);

    for (const pty of r.made) {
      const kill = pty.kill.bind(pty);
      pty.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => pty.exit(0), 10);
      };
    }

    const d = resolveAgentsDeps({ ...r.deps, stopWaitMs: 10_000 });
    const seen = new Set<string>();
    let done = false;
    const swap = relaunchAgent(d, "be-dev", "north", { auto: true }).finally(
      () => (done = true),
    );
    while (!done) {
      seen.add(await agentInputState(d, "be-dev", new Set(), 0));
      await new Promise((res) => setImmediate(res));
    }
    await swap;
    expect(readRecord(r.stateDir, "be-dev")!.resumeToken).not.toBe(token);
    expect(seen.size).toBeGreaterThan(0);
    expect([...seen]).not.toContain("missing");
  });
});
