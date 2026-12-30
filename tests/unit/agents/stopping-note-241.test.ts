import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  agentInputState,
  resolveAgentsDeps,
  restartAgent,
} from "../../../src/agents/agent-ops.js";
import { listAgents } from "../../../src/agents/rows-cli.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

async function gaveUp(): Promise<Rig> {
  const r = await rig({ stopWaitMs: 100 });
  r.config.restartWaitMs = 200;
  expect(
    await cmdAgents(
      ["start", "-w", "north", "--persona", "planner"],
      r.deps,
    ),
  ).toBe(0);
  const rec = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { session: { id: string } };
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec.session.id, Buffer.from("plan the release\r"));
  await settle();
  c.close();
  r.made[0].emit("\x1b[2J\x1b[H──────────\r\n❯ \r\n──────────\r\n");
  await expect(
    restartAgent(resolveAgentsDeps(r.deps), "planner", "north", "now"),
  ).rejects.toBeInstanceOf(Error);
  const after = JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "planner.json"), "utf-8"),
  ) as { restartFailed?: { at: string } };
  expect(after.restartFailed?.at).toEqual(expect.any(String));
  return r;
}

describe("issue 241: a restart Den gave up on, with the old process still alive", () => {
  it("is not typed into", async () => {
    const r = await gaveUp();
    const d = resolveAgentsDeps(r.deps);
    expect(await agentInputState(d, "planner", new Set(), 20)).toBe("stopped");
  }, 30_000);

  it("is listed as stopping, not running", async () => {
    const r = await gaveUp();
    const rows = await listAgents(resolveAgentsDeps(r.deps), "north");
    expect(rows.find((x) => x.agent === "planner")?.state).toBe("stopping");
  }, 30_000);
});
