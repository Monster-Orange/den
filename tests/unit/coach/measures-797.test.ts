import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { mineAsks } from "../../../src/coach/asks.js";
import {
  collectMeasures,
  readMeasures,
} from "../../../src/coach/measures/rollup.js";
import { runCoach } from "../../../src/coach/run.js";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";
import { weekOf } from "../../../src/coach/measures/week.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";

const at = (day: number, h: number, m = 0) =>
  new Date(2026, 11, day, h, m).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;
const NOW = at(30, 12);
const THIS_WEEK = "2026-12-27";
const LAST_WEEK = "2026-12-20";

let dir = "";
let gate = "";
let transcript = "";

const reply = (ms: number, id: string, input = 10) => ({
  type: "assistant",
  timestamp: iso(ms),
  message: {
    id,
    role: "assistant",
    content: [],
    usage: {
      input_tokens: input,
      output_tokens: 2,
      cache_read_input_tokens: 80,
      cache_creation_input_tokens: 10,
    },
  },
});
const prompt = (ms: number) => ({
  type: "user",
  timestamp: iso(ms),
  message: { role: "user", content: "x-go" },
});
const jsonl = (file: string, rows: unknown[]) =>
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

const record = { id: "worker", workspace: "north", runtime: "den-claude" };

const collect = (now = NOW) =>
  collectMeasures({
    stateDir: dir,
    gateDir: gate,
    now,
    idleMinutes: 10,
    records: [record as unknown as AgentRecord],
    files: () => (fs.existsSync(transcript) ? [transcript] : []),
    asks: mineAsks,
  });

const held = (rows: Record<string, unknown>[]) =>
  fs.writeFileSync(
    path.join(dir, "held-writes.json"),
    JSON.stringify({ version: 1, items: [], ended: rows }),
  );

const slot = (id: string, event: string, ms: number, more = {}) => ({
  at: iso(ms),
  id,
  event,
  kind: "cpu",
  who: "Den · den · agent:worker",
  label: "x",
  ...more,
});

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-797-")));
  gate = path.join(dir, "gate");
  fs.mkdirSync(gate);
  transcript = path.join(dir, "t.jsonl");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 797: a week's tokens and waiting, from real records", () => {
  it("weeks run Sunday to Saturday, local time", () => {
    expect(weekOf(at(27, 0))).toBe(THIS_WEEK);
    expect(weekOf(at(26, 23, 59))).toBe(LAST_WEEK);
  });

  it("adds tokens in the week they were used, one reply once", async () => {
    jsonl(transcript, [
      reply(at(22, 9), "a", 100),
      reply(at(28, 9), "b"),
      reply(at(28, 9), "b"),
      reply(at(29, 9), "c"),
    ]);
    const { weeks } = await collect();
    expect(weeks[THIS_WEEK].agents.worker.tokens).toEqual({
      input: 20,
      output: 4,
      cacheRead: 160,
      cacheWrite: 20,
      calls: 2,
    });
    expect(weeks[LAST_WEEK].agents.worker.tokens?.input).toBe(100);
    expect(weeks[THIS_WEEK].agents.worker.project).toBe("north");
  });

  it("an agent that didn't run has no tokens and no idle time, not zeros", async () => {
    jsonl(transcript, [reply(at(28, 9), "a")]);
    const { weeks } = await collect();
    const last = weeks[LAST_WEEK].agents.worker;
    expect([last.tokens, last.idle]).toEqual([undefined, undefined]);
  });

  it("on a person: a person's decisions only, asked to answered", async () => {
    jsonl(transcript, [reply(at(28, 9), "a")]);
    const row = (id: string, more: Record<string, unknown>) => ({
      id,
      actor: "agent:worker",
      state: "done",
      requestedAt: at(28, 10),
      decidedAt: at(28, 10, 30),
      decidedBy: "s1",
      ...more,
    });
    held([
      row("w1", {}),
      row("w2", { decidedBy: "auto:approvals policy: auto" }),
      row("w3", { state: "expired" }),
      row("w4", { actor: "agent:someone-else" }),
    ]);
    const { weeks } = await collect();
    expect(weeks[THIS_WEEK].agents.worker.person).toEqual({ w1: 30 * MIN });
  });

  it("on the test queue: asked to given, this install's rows only", async () => {
    jsonl(transcript, [reply(at(28, 9), "a")]);
    jsonl(path.join(gate, "events.jsonl"), [
      slot("old", "asked", at(1, 9)),
      slot("s1", "asked", at(28, 11)),
      slot("s1", "granted", at(28, 11, 20)),
      slot("s2", "asked", at(28, 11), { install: "/x-other-install" }),
      slot("s2", "granted", at(28, 12), { install: "/x-other-install" }),
    ]);
    const { weeks } = await collect();
    expect(weeks[THIS_WEEK].agents.worker.queue).toEqual({ s1: 20 * MIN });
  });

  it("idle: a gap longer than the setting before the next prompt, less any wait in it", async () => {
    jsonl(transcript, [
      reply(at(28, 9), "a"),
      prompt(at(28, 9, 8)),
      reply(at(28, 9, 9), "b"),
      prompt(at(28, 10, 9)),
    ]);
    jsonl(path.join(gate, "events.jsonl"), [
      slot("old", "asked", at(1, 9)),
      slot("s1", "asked", at(28, 9, 39)),
      slot("s1", "granted", at(28, 9, 59)),
    ]);
    const { weeks } = await collect();
    expect(weeks[THIS_WEEK].agents.worker.idle).toBe(40 * MIN);
  });

  it("keeps what it counted after the records are gone", async () => {
    jsonl(transcript, [reply(at(28, 9), "a")]);
    held([
      {
        id: "w1",
        actor: "agent:worker",
        state: "denied",
        requestedAt: at(28, 10),
        decidedAt: at(28, 10, 5),
        decidedBy: "s1",
      },
    ]);
    await collect();
    fs.rmSync(transcript);
    held([]);
    await collect(NOW + MIN);
    const w = readMeasures(dir)!.weeks[THIS_WEEK].agents.worker;
    expect([w.tokens?.calls, w.person]).toEqual([1, { w1: 5 * MIN }]);
  });

  it("a week older than the records say nothing, rather than zero", async () => {
    jsonl(transcript, [reply(at(22, 9), "a")]);
    const { weeks } = await collect();
    const last = weeks[LAST_WEEK].agents.worker;
    expect([last.person, last.queue]).toEqual([undefined, undefined]);
  });

  it("a Coach run records the measures", async () => {
    jsonl(transcript, [reply(at(28, 9), "a")]);
    await runCoach({
      stateDir: dir,
      gateDir: gate,
      settings: { ...COACH_DEFAULTS },
      now: NOW,
      records: () => [record as unknown as AgentRecord],
      source: () => undefined,
    });
    const week = readMeasures(dir)!.weeks[THIS_WEEK];
    expect(week.agents.worker).toEqual({ project: "north" });
  });

  const coachRun = () =>
    runCoach({
      stateDir: dir,
      gateDir: gate,
      settings: { ...COACH_DEFAULTS },
      now: NOW,
      records: () => [record as unknown as AgentRecord],
      source: () => undefined,
    });

  it.each(["{half", "null"])(
    "a damaged held-writes.json (%s) leaves waiting on a person with no data",
    async (text) => {
      jsonl(transcript, [reply(at(28, 9), "a")]);
      fs.writeFileSync(path.join(dir, "held-writes.json"), text);
      await coachRun();
      const worker = readMeasures(dir)!.weeks[THIS_WEEK].agents.worker;
      expect(worker.project).toBe("north");
      expect(worker.person).toBeUndefined();
    },
  );

  it("a damaged held-writes.json counts no waits on a person, not zero", async () => {
    jsonl(transcript, [reply(at(28, 9), "a")]);
    fs.writeFileSync(path.join(dir, "held-writes.json"), "{half");
    const worker = (await collect()).weeks[THIS_WEEK].agents.worker;
    expect(worker.tokens?.calls).toBe(1);
    expect(worker.person).toBeUndefined();
  });

  it("a Coach run succeeds when the measures can't be saved", async () => {
    fs.mkdirSync(path.join(dir, "coach", "measures.json"), { recursive: true });
    await expect(coachRun()).resolves.toMatchObject({ version: 1 });
  });
});
