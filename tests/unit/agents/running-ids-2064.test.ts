import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runningAgentIds } from "../../../src/agents/running-ids.js";
import {
  listRecords,
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";
import type { SessionInfo } from "../../../src/sessions/types.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "running-ids-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const rec = (id: string, ws: string, extra: Partial<AgentRecord> = {}) =>
  ({
    id,
    persona: "p",
    runtime: "den-claude",
    workspace: ws,
    cwd: dir,
    session: { backend: "den-pty", id: `sid-${id}` },
    sessionName: `den-${ws}:${id}`,
    startedAt: "2026-12-22T00:00:00.000Z",
    ...extra,
  }) as unknown as AgentRecord;

const sess = (id: string, ws: string, extra: Partial<SessionInfo> = {}) =>
  ({
    ref: { backend: "den-pty", id: `sid-${id}` },
    name: `den-${ws}:${id}`,
    pid: 1,
    startedAt: "2026-12-22T00:00:00.000Z",
    ...extra,
  }) as SessionInfo;

describe("issue 2064: the heartbeat's cheap running check", () => {
  it("counts only running sessions of this project, and notes an exit", async () => {
    for (const r of [
      rec("run", "north"),
      rec("stopping", "north", { stoppedAt: "2026-12-22T01:00:00.000Z" }),
      rec("gone", "north"),
      rec("other", "south"),
      rec("nosession", "north"),
    ])
      writeRecord(dir, r);
    const sessions = [
      sess("run", "north"),
      sess("stopping", "north", { startedAt: "2026-12-22T00:00:00.000Z" }),
      sess("gone", "north", { exited: true, exitCode: 0 }),
      sess("other", "south"),
      sess("orphan", "north"),
    ];
    const d = {
      dist: "den",
      stateDir: () => dir,
      sessionTmpBase: dir,
      connectExisting: async () => ({
        list: async () => sessions,
        close: () => undefined,
      }),
    };
    const got = await runningAgentIds(d as never, "north");
    expect([...got]).toEqual(["run"]);
    const gone = listRecords(dir).find((r) => r.id === "gone");
    expect(typeof gone?.endedAt).toBe("string");
    expect(gone?.exitCode).toBe(0);
    const run = listRecords(dir).find((r) => r.id === "run");
    expect(run?.endedAt).toBeUndefined();
  });
});
