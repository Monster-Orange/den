import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { runningAgentsOf } from "../../../src/ui/cli/setting-change-applies.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

let dir = "";
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2853r-")));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const rec = (id: string, extra: Partial<AgentRecord> = {}) =>
  writeRecord(dir, {
    id,
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: `gone-${id}` },
    sessionName: `north:${id}`,
    startedAt: "2026-12-15T08:00:00.000Z",
    permission: "auto",
    ...extra,
  } as AgentRecord);

describe("issue 2853: the running agents named in the Review window", () => {
  it("names the running one, not a stopped, ended or failed-to-restart one", () => {
    rec("running");
    rec("stopped", { stoppedAt: "2026-12-15T09:00:00.000Z" });
    rec("ended", { endedAt: "2026-12-15T09:00:00.000Z", exitCode: 0 });
    rec("failed", {
      restartFailed: { at: "2026-12-15T09:00:00.000Z", why: "no session" },
    });
    expect(runningAgentsOf(dir)).toEqual(["running"]);
  });
});
