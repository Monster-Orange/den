import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  resolveAgentsDeps,
  typeIntoAgent,
} from "../../../src/agents/agent-ops.js";
import {
  clearDraft,
  noteInput,
} from "../../../src/shared/agents/draft-input.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import "../../../src/shared/agents/runtimes.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

const MARK = "zq7queued";

async function held(draft: boolean) {
  const r = await rig();
  await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps);
  await settle();
  r.made[0].emit("\x1b[2J\x1b[H> ");
  await settle();
  const d = resolveAgentsDeps(r.deps);
  const sid = readRecord(r.stateDir, "planner")!.session.id;
  if (draft) {
    r.made[0].emit("half a sen");
    await settle();
    noteInput(sid, Buffer.from("half a sen"));
  }
  const sent = typeIntoAgent(d, "planner", MARK);
  await new Promise((res) => setTimeout(res, 700));
  const wrote = () => Buffer.concat(r.made[0].writes).toString();
  const clear = () => {
    r.made[0].emit("\x1b[2J\x1b[H> ");
    clearDraft(sid);
  };
  const recreate = () => {
    const old = readRecord(r.stateDir, "planner")!;
    fs.rmSync(path.join(r.stateDir, "agents", "planner.json"));
    const { recordId: _gone, ...rest } = old;
    writeRecord(r.stateDir, rest);
  };
  return { r, sent, wrote, clear, recreate };
}

describe("typeIntoAgent keeps to the agent it was called for", () => {
  for (const draft of [true, false])
    it(`${draft ? "a draft held" : "waiting for a quiet screen"}, the agent removed and re-created meanwhile: nothing typed`, async () => {
      const t = await held(draft);
      t.recreate();
      if (draft) t.clear();
      expect(await t.sent).toBe(false);
      expect(t.wrote()).not.toContain(MARK);
    }, 30_000);

  it("a draft held and cleared, the same agent: typed", async () => {
    const t = await held(true);
    expect(t.wrote()).not.toContain(MARK);
    t.clear();
    expect(await t.sent).toBe(true);
    expect(t.wrote()).toContain(MARK);
  }, 30_000);
});
