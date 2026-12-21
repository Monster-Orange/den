import { afterEach, describe, expect, it } from "@jest/globals";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { setRotateValue } from "../../../src/shared/agents/rotate-settings.js";
import {
  policyResolver,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { cleanupRigs, rig } from "./helpers/rig.js";

afterEach(async () => {
  await cleanupRigs();
});

const AGENTS = 140;

describe("one pass over the agents reads each workspace's services once (issue 2064)", () => {
  it("140 agents in one workspace: the services are looked up once, and each agent still gets its service", async () => {
    let reads = 0;
    const r = await rig({
      workspaceServices: (ws) => {
        reads++;
        return ws === "north"
          ? [
              { address: "shop", path: "/elsewhere/shop" },
              {
                address: "notes",
                path: path.join(r.dir, "workspaces", "north"),
              },
            ]
          : [];
      },
    });
    setRotateValue(r.stateDir, "service", "notes", "on_due", "ask");
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
    expect(
      await cmdAgents(
        ["start", "-w", "north", "--persona", "be-dev"],
        r.deps,
      ),
    ).toBe(0);
    const one = readRecord(r.stateDir, "be-dev")!;
    const d = resolveAgentsDeps(r.deps);
    const resolve = policyResolver(d);
    reads = 0;
    const policies = Array.from({ length: AGENTS }, (_, i) =>
      resolve({ ...one, id: `be-dev-${i}` }),
    );
    expect(policies.map((p) => p?.from?.on_due)).toEqual(
      Array(AGENTS).fill("service notes"),
    );
    expect(reads).toBe(1);
  });
  it("the next pass reads the services again, so a moved service is seen at once", async () => {
    let notesAt = "";
    const r = await rig({
      workspaceServices: (ws) =>
        ws === "north" ? [{ address: "notes", path: notesAt }] : [],
    });
    notesAt = path.join(r.dir, "workspaces", "north");
    setRotateValue(r.stateDir, "service", "notes", "on_due", "ask");
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
    expect(
      await cmdAgents(
        ["start", "-w", "north", "--persona", "be-dev"],
        r.deps,
      ),
    ).toBe(0);
    const one = readRecord(r.stateDir, "be-dev")!;
    const d = resolveAgentsDeps(r.deps);
    expect(policyResolver(d)(one)?.from?.on_due).toBe("service notes");
    notesAt = "/elsewhere/notes";
    expect(policyResolver(d)(one)?.from?.on_due).not.toBe("service notes");
  });
});
