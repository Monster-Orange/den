import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import { mineAsks, type AskStats } from "../../../src/coach/asks.js";
import { coachBreakdown } from "../../../src/coach/breakdown.js";
import type { AgentRecord } from "../../../src/shared/agents/records.js";
import { mineTranscript } from "../../../src/shared/usage/transcript.js";
import type { UsageSource } from "../../../src/shared/usage/sources.js";
import type { TranscriptStats } from "../../../src/shared/usage/transcript.js";

const CAP = 1000;
const DAY = 86_400_000;
const NOW = Date.parse("2026-11-22T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const dir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-coach-cap-"));
  tmp.push(d);
  return d;
};

describe("issue 2928: the Coach keeps a bounded number of prompts per agent", () => {
  it("a transcript with many messages yields at most the cap, newest first kept", async () => {
    const f = path.join(dir(), "s1.jsonl");
    const total = CAP * 3 + 500;
    const lines: string[] = [];
    for (let i = 0; i < total; i++)
      lines.push(
        `{"type":"user","timestamp":"${iso(NOW - (total - i) * 1000)}","message":{"role":"user","content":"message number ${i}"}}`,
      );
    fs.writeFileSync(f, lines.join("\n") + "\n");
    const s = await mineAsks(f, {});
    expect(s.prompts!.length).toBeLessThanOrEqual(CAP);
    expect(s.prompts!.some((p) => p.text.includes(`number ${total - 1}`))).toBe(
      true,
    );
    expect(s.prompts!.some((p) => p.text.endsWith("number 0"))).toBe(false);
  });

  it("the counts still see every message: 3500 prompts count as 3500", async () => {
    const f = path.join(dir(), "s1.jsonl");
    const lines: string[] = [];
    for (let i = 0; i < 3500; i++)
      lines.push(
        `{"type":"user","timestamp":"${iso(NOW - (3500 - i) * 1000)}","message":{"role":"user","content":"message number ${i}"}}`,
      );
    fs.writeFileSync(f, lines.join("\n") + "\n");
    const stats = await mineTranscript(f, {});
    expect(stats.prompts).toBe(3500);
    const asks = await mineAsks(f, {});
    expect(asks.prompts!.length).toBeLessThanOrEqual(CAP);
    expect(asks.asks).toEqual([]);
  });

  it("the report's prompt total is the real total, whatever the list keeps", async () => {
    const f = "t9-a";
    const src: UsageSource = {
      id: "fake",
      runtimes: ["den-claude"],
      root: () => "/fake",
      agentFiles: () => [f],
      files: () => [f],
      mine: async () =>
        ({
          file: f,
          subagent: false,
          calls: 1,
          tokens: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 },
          models: {},
          tools: {},
          toolErrors: {},
          denials: 0,
          polls: 0,
          sleepSeconds: 0,
          compactions: 0,
          prompts: 3500,
          corrections: 0,
          interrupts: 0,
          agentSpawns: 0,
          activeSeconds: 1,
          prMerges: [],
          first: NOW - DAY,
          last: NOW - DAY + 1000,
        }) as TranscriptStats,
      asks: async (): Promise<AskStats> => ({
        asks: [],
        sends: [],
        received: [],
        prompts: Array.from({ length: 3500 }, (_, i) => ({
          at: NOW - DAY + i,
          text: `p${i}`,
        })),
      }),
    };
    const rec = {
      id: "bo",
      workspace: "shop",
      persona: "builder",
      runtime: "den-claude",
      session: { host: "local", id: "s-bo" },
      sessionName: "shop-bo",
      startedAt: iso(NOW - 30 * DAY),
      resumeToken: "t9",
    } as unknown as AgentRecord;
    const report = await coachBreakdown([rec], {
      stateDir: dir(),
      now: NOW,
      days: 7,
      source: () => src,
      after: 3,
      sentenceWords: 8,
    });
    expect(report.agents[0].asks!.stats!.prompts!.length).toBeLessThanOrEqual(
      CAP,
    );
    expect(report.agents[0].metrics?.prompts).toBe(3500);
    expect(report.totals.prompts).toBe(3500);
  });

  it("one agent's prompts across many transcripts are merged to at most the cap", async () => {
    const files = ["t1-a", "t1-b", "t1-c"];
    const fakeStats = (file: string): TranscriptStats =>
      ({
        file,
        subagent: false,
        calls: 1,
        tokens: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 },
        models: {},
        tools: {},
        toolErrors: {},
        denials: 0,
        polls: 0,
        sleepSeconds: 0,
        compactions: 0,
        prompts: 1,
        corrections: 0,
        interrupts: 0,
        agentSpawns: 0,
        activeSeconds: 1,
        prMerges: [],
        first: NOW - DAY,
        last: NOW - DAY + 1000,
      }) as TranscriptStats;
    const per = 800;
    const src: UsageSource = {
      id: "fake",
      runtimes: ["den-claude"],
      root: () => "/fake",
      agentFiles: () => files,
      files: () => files,
      mine: async (f) => fakeStats(f),
      asks: async (f): Promise<AskStats> => {
        const k = files.indexOf(f);
        return {
          asks: [],
          sends: [],
          received: [],
          prompts: Array.from({ length: per }, (_, i) => ({
            at: NOW - DAY + k * per + i,
            text: `p${k * per + i}`,
          })),
        };
      },
    };
    const rec = {
      id: "ana",
      workspace: "shop",
      persona: "builder",
      runtime: "den-claude",
      session: { host: "local", id: "s-ana" },
      sessionName: "shop-ana",
      startedAt: iso(NOW - 30 * DAY),
      resumeToken: "t1",
    } as unknown as AgentRecord;
    const report = await coachBreakdown([rec], {
      stateDir: dir(),
      now: NOW,
      days: 7,
      source: () => src,
      after: 3,
      sentenceWords: 8,
    });
    const prompts = report.agents[0].asks!.stats!.prompts!;
    expect(prompts.length).toBeLessThanOrEqual(CAP);
    expect(prompts.some((p) => p.text === `p${3 * per - 1}`)).toBe(true);
    expect(prompts.some((p) => p.text === "p0")).toBe(false);
  });
});
