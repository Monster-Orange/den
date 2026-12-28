import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";
import { coachBreakdown } from "../../../src/coach/breakdown.js";
import { coachFindings } from "../../../src/coach/findings.js";
import { costOf } from "../../../src/coach/page.js";
import { linkApply } from "../../../src/coach/applies.js";
import { FINDING_DEFAULTS } from "../../../src/coach/settings.js";
import { mineTranscript } from "../../../src/shared/usage/transcript.js";
import type { UsageSource } from "../../../src/shared/usage/sources.js";

const DAY = 86_400_000;
const NOW = Date.parse("2026-11-22T12:00:00.000Z");
const CHANGED = NOW - 2 * DAY;
const iso = (ms: number) => new Date(ms).toISOString();
const OPUS = "claude-opus-5-5";
const SONNET = "claude-sonnet-5-5";

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const dir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-coach-fork-"));
  tmp.push(d);
  return d;
};

function calls(model: string, at: number, n: number, key: string): string {
  return Array.from({ length: n }, (_, i) =>
    JSON.stringify({
      type: "assistant",
      timestamp: iso(at + i * 1000),
      requestId: `${key}-${i}`,
      message: {
        id: `${key}-${i}`,
        model,
        content: [],
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    }),
  ).join("\n");
}

function transcripts(
  subs: readonly { type: string; text: string }[],
): UsageSource {
  const root = dir();
  const main = path.join(root, "c1.jsonl");
  fs.writeFileSync(main, calls(OPUS, NOW - DAY, 3, "main"));
  const under = path.join(root, "c1", "subagents");
  fs.mkdirSync(under, { recursive: true });
  const files = subs.map((s, i) => {
    const f = path.join(under, `agent-${i}.jsonl`);
    fs.writeFileSync(f, s.text);
    fs.writeFileSync(
      path.join(under, `agent-${i}.meta.json`),
      JSON.stringify({ agentType: s.type }),
    );
    return f;
  });
  return {
    id: "den-claude",
    runtimes: ["den-claude"],
    root: () => root,
    agentFiles: () => [main, ...files],
    files: () => [main, ...files],
    mine: (f, o) => mineTranscript(f, o),
  };
}

async function report(
  subs: readonly { type: string; text: string }[],
  o: { changed?: boolean } = {},
) {
  const st = dir();
  const rec = {
    id: "builder",
    workspace: "shop",
    persona: "builder",
    runtime: "den-claude",
    session: { host: "local", id: "s-1" },
    sessionName: "shop-builder",
    startedAt: iso(NOW - 30 * DAY),
    resumeToken: "c1",
    ...(o.changed
      ? { subagents: { model: "sonnet", from: "persona" as const } }
      : {}),
  } as unknown as AgentRecord;
  writeRecord(st, rec);
  if (o.changed)
    linkApply(st, "subagent_opus:builder", "a1", iso(CHANGED), 100, {
      persona: "builder",
      workspace: "shop",
      before: null,
      after: null,
    });
  const source = transcripts(subs);
  const r = await coachBreakdown([rec], {
    stateDir: st,
    now: NOW,
    days: 7,
    source: () => source,
  });
  return { r, findings: coachFindings(r, FINDING_DEFAULTS) };
}

const kinds = (f: readonly { kind: string }[]) =>
  f.map((x) => x.kind).filter((k) => k.startsWith("subagent_"));
const N = FINDING_DEFAULTS.min_subagent_calls;

describe("issue 3380: Coach's subagent model findings", () => {
  it("counts fork calls apart from the calls the model setting moves", async () => {
    const { r, findings } = await report([
      { type: "fork", text: calls(OPUS, NOW - DAY, N + 5, "f") },
      { type: "general-purpose", text: calls(SONNET, NOW - DAY, N, "g") },
    ]);
    expect(r.agents[0].models?.subagent).toEqual({ [SONNET]: N });
    expect(r.agents[0].metrics?.subagent_opus_pct).toBe(0);
    expect(kinds(findings)).toEqual(["subagent_fork"]);
    const fork = findings.find((f) => f.kind === "subagent_fork")!;
    expect(fork.evidence).toEqual({ fork_calls: N + 5, subagent_calls: N });
    expect(costOf(fork, 7)).toEqual({ count: N + 5, unit: "fork_calls" });
  });

  it("gives the fork line beside the model line when both are on Opus", async () => {
    const { findings } = await report([
      { type: "fork", text: calls(OPUS, NOW - DAY, N * 3, "f") },
      { type: "general-purpose", text: calls(OPUS, NOW - DAY, N, "g") },
    ]);
    expect(kinds(findings)).toEqual(["subagent_opus", "subagent_fork"]);
  });

  it("counts only the calls made after the model was changed", async () => {
    const subs = [
      { type: "general-purpose", text: calls(OPUS, CHANGED - DAY, N * 4, "o") },
      { type: "fork", text: calls(OPUS, CHANGED - DAY, N, "of") },
      { type: "general-purpose", text: calls(SONNET, NOW - DAY, N, "n") },
    ];
    expect(kinds((await report(subs)).findings)).toContain("subagent_opus");
    const { r, findings } = await report(subs, { changed: true });
    expect(r.agents[0].models?.subagent).toEqual({ [SONNET]: N });
    expect(r.agents[0].metrics?.subagent_opus_pct).toBe(0);
    expect(kinds(findings)).toEqual([]);
  });
});
