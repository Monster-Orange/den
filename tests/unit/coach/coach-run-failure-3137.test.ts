import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { coachBreakdown } from "../../../src/coach/breakdown.js";
import {
  CoachRunError,
  classifyReadError,
  createRunTracker,
  retryHelps,
} from "../../../src/coach/run-state.js";
import { markSeen, readSeen } from "../../../src/coach/seen.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";
import type { UsageSource } from "../../../src/shared/usage/sources.js";
import { conversationsFile } from "../../../src/shared/agents/records.js";

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const state = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-3137-"));
  tmp.push(d);
  return d;
};

const errno = (code: string) => Object.assign(new Error(code), { code });

describe("issue 3137: why a Coach run failed", () => {
  it("a file being written is a code that Run again helps", () => {
    expect(classifyReadError(new SyntaxError("Unexpected end of JSON input"))).toBe("file_being_written");
    expect(classifyReadError(errno("EBUSY"))).toBe("file_being_written");
    expect(retryHelps("file_being_written")).toBe(true);
  });

  it("a missing record is a code that Run again does not help", () => {
    expect(classifyReadError(errno("ENOENT"))).toBe("record_missing");
    expect(retryHelps("record_missing")).toBe(false);
  });

  it("anything else is read_failed", () => {
    expect(classifyReadError(new Error("boom"))).toBe("read_failed");
  });

  it("coachBreakdown names the agent whose read failed", async () => {
    const stateDir = state();
    const rec = {
      id: "writer",
      workspace: "shop",
      persona: "builder",
      runtime: "den-claude",
      session: { host: "local", id: "s" },
      sessionName: "shop-writer",
      startedAt: "2026-11-01T00:00:00.000Z",
    } as unknown as AgentRecord;
    fs.mkdirSync(path.dirname(conversationsFile(stateDir, "writer")), { recursive: true });
    fs.writeFileSync(
      conversationsFile(stateDir, "writer"),
      JSON.stringify([{ id: "c1", from: "2026-12-17T00:00:00.000Z", why: "start" }]),
    );
    const source = {
      agentFiles: () => ["/x/c1.jsonl"],
      mine: async () => {
        throw errno("ENOENT");
      },
    } as unknown as UsageSource;
    const got = await coachBreakdown([rec], {
      stateDir,
      now: Date.parse("2026-12-18T00:00:00.000Z"),
      days: 7,
      source: () => source,
    }).catch((e: unknown) => e);
    expect(got).toBeInstanceOf(CoachRunError);
    expect(got).toMatchObject({ agentId: "writer", reasonCode: "record_missing" });
  });

  it("the tracker keeps a failed run's agent, reason and retry, and clears it on the next good run", async () => {
    const t = createRunTracker();
    const e = new CoachRunError("x");
    e.agentId = "writer";
    e.reasonCode = "file_being_written";
    await t.start(async () => {
      throw e;
    }, () => 1_000);
    expect(t.snapshot().failed).toMatchObject({
      agentId: "writer",
      reasonCode: "file_being_written",
      retryHelps: true,
    });
    await t.start(async () => ({ version: 1 }) as never, () => 2_000);
    expect(t.snapshot().failed).toBeNull();
  });

  it("the tracker reports progress done and total while running", async () => {
    const t = createRunTracker();
    let release!: () => void;
    const gate = new Promise<void>((x) => (release = x));
    const p = t.start(async (progress) => {
      progress(3, 5);
      await gate;
      return { version: 1 } as never;
    }, () => 0);
    expect(t.snapshot()).toMatchObject({ running: true, progress: { done: 3, total: 5 } });
    release();
    await p;
    expect(t.snapshot()).toMatchObject({ running: false, progress: null });
  });
});

describe("issue 3137: the findings the person has seen on the Coach page", () => {
  it("starts empty, and remembers what was marked", () => {
    const d = state();
    expect(readSeen(d)).toEqual([]);
    markSeen(d, ["polling:a", "denials:b"]);
    expect(readSeen(d).sort()).toEqual(["denials:b", "polling:a"]);
  });
});
