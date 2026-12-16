import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { agentRows } from "../../../src/agents/rows-cli.js";
import {
  conversationsFile,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";
import { setPoc } from "../../../src/shared/agents/standing.js";

let stateDir: string;
beforeEach(() => {
  stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-standing-rows-"));
});
afterEach(() => fs.rmSync(stateDir, { recursive: true, force: true }));

const rec = (id: string) =>
  ({
    id,
    workspace: "north",
    runtime: "claude",
    session: { id: `s-${id}` },
    startedAt: "2026-11-10T00:00:00.000Z",
    endedAt: "2026-11-10T01:00:00.000Z",
  }) as unknown as AgentRecord;

const standingOnly = (...ids: string[]) =>
  ((r: AgentRecord) => ({ standing: ids.includes(r.id) })) as never;

describe("issue 2435: each agent row says whether the agent stays", () => {
  it("marks standing agents, their session number and the point of contact", () => {
    fs.mkdirSync(path.dirname(conversationsFile(stateDir, "lead")), {
      recursive: true,
    });
    fs.writeFileSync(
      conversationsFile(stateDir, "lead"),
      JSON.stringify([
        { id: "a", from: "2026-11-09T00:00:00.000Z", why: "start" },
        { id: "b", from: "2026-11-10T00:00:00.000Z", why: "rotation" },
      ]),
    );
    setPoc(stateDir, "north", "lead");
    const rows = agentRows(
      [],
      [rec("lead"), rec("rev"), rec("worker")],
      stateDir,
      standingOnly("lead", "rev"),
    );
    expect(
      Object.fromEntries(
        rows.map((r) => [r.agent, [r.standing, r.sessionNo, r.poc]]),
      ),
    ).toEqual({
      lead: [true, 2, true],
      rev: [true, 1, undefined],
      worker: [undefined, undefined, undefined],
    });
  });
});
