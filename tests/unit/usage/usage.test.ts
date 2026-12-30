import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { realFile, sourceFiles } from "../helpers/source-dirs.js";
import { listRecords } from "../../../src/shared/agents/records.js";
import { KIND_TIERS } from "../../../src/page-kit/plugins/manifest.js";
import {
  agentUsage,
  attributedPct,
  renderReport,
  weeklyMetrics,
} from "../../../src/shared/usage/report.js";
import {
  claudeCodeSource,
  sourceFor,
  usageSources,
} from "../../../src/shared/usage/sources.js";
import { mineTranscript } from "../../../src/shared/usage/transcript.js";
import { cmdUsage } from "../../../src/ui/cli/usage-command.js";
import { token, writeCodexSample, writeUsageFixture } from "./fixture.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function fixture(o: { codex?: boolean } = {}) {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-usage-")),
  );
  tmps.push(dir);
  const f = writeUsageFixture(dir);
  const env = {
    HOME: dir,
    CLAUDE_CONFIG_DIR: path.join(dir, "claude"),
    CODEX_HOME: path.join(dir, "codex"),
  };
  if (o.codex) writeCodexSample(env.CODEX_HOME);
  return { dir, env, ...f };
}

describe("the usage plugin kind", () => {
  it("is a server-tier kind, with Claude Code's transcripts as Den's built-in source", () => {
    expect(KIND_TIERS.usage).toBe("server");
    expect(usageSources().map((s) => s.id)).toContain("claude-code");
    expect(sourceFor("den-claude")?.id).toBe("claude-code");
    expect(sourceFor("codex")?.id).toBe("codex");
  });

  it("reads $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects", () => {
    expect(claudeCodeSource.root({ HOME: "/h" })).toBe("/h/.claude/projects");
    expect(claudeCodeSource.root({ HOME: "/h", CLAUDE_CONFIG_DIR: "/c" })).toBe(
      "/c/projects",
    );
  });

  it("an agent's files are its conversation's and its subagents', by its token only", () => {
    const f = fixture();
    expect(
      claudeCodeSource.agentFiles(token(2), f.env).map((x) => path.basename(x)),
    ).toEqual([`${token(2)}.jsonl`, "agent-explore.jsonl"]);
    expect(claudeCodeSource.agentFiles("../etc", f.env)).toEqual([]);
  });

  it("the usage modules import no network code: it reads locally and never sends", () => {
    const dir = path.join(process.cwd(), "src", "shared", "usage");
    const files = sourceFiles(dir, { match: /\.ts$/ });
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const file of [
      ...files,
      realFile(
        path.join(process.cwd(), "src", "ui", "cli", "usage-command.ts"),
      ),
    ]) {
      const src = fs.readFileSync(file, "utf-8");
      expect([
        file,
        /from "(https?|net|dgram|tls|child_process)"|\bfetch\(|XMLHttpRequest|WebSocket/.test(
          src,
        ),
      ]).toEqual([file, false]);
    }
  });
});

describe("one transcript", () => {
  it("counts tokens once per message, tools, polls, compactions, prompts and corrections, and the outcome", async () => {
    const f = fixture();
    const [file] = claudeCodeSource.agentFiles(token(1), f.env);
    const s = await mineTranscript(file);
    expect(s.calls).toBe(5);
    expect(s.tokens).toEqual({
      input: 50,
      output: 1000,
      cacheRead: 200_000,
      cacheWrite: 5000,
    });
    expect(s.tools).toEqual({ Bash: 3 });
    expect(s.compactions).toBe(1);
    expect(s.prompts).toBe(1);
    expect(s).toMatchObject({
      prOpened: "https://github.com/acme/notes/pull/101",
      prMerges: [{ ref: "" }],
      testsGreen: true,
    });
    expect(s.last! - s.first!).toBe(900_000);
    const red = await mineTranscript(
      claudeCodeSource.agentFiles(token(5), f.env)[0],
    );
    expect(red.testsGreen).toBe(false);
    expect(red.toolErrors).toEqual({ Bash: 1 });
    const polled = await mineTranscript(
      claudeCodeSource.agentFiles(token(7), f.env)[0],
    );
    expect(polled).toMatchObject({
      polls: 1,
      sleepSeconds: 30,
      corrections: 1,
      prompts: 2,
    });
    expect(polled.testsGreen).toBeUndefined();
  });

  it("D39: a compaction's summary is no prompt and no correction", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-usage-d39-"));
    try {
      const file = path.join(dir, "t.jsonl");
      const u = (content: string, extra: Record<string, unknown> = {}) =>
        JSON.stringify({
          type: "user",
          message: { role: "user", content },
          ...extra,
        });
      fs.writeFileSync(
        file,
        [
          u("Write the report"),
          u("This session is being continued. No, that's wrong: redo it", {
            isCompactSummary: true,
            isVisibleInTranscriptOnly: true,
          }),
        ].join("\n") + "\n",
      );
      const s = await mineTranscript(file);
      expect({ prompts: s.prompts, corrections: s.corrections }).toEqual({
        prompts: 1,
        corrections: 0,
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("says when no source reads a runtime", async () => {
    const f = fixture();
    const [rec] = listRecords(f.stateDir);
    const [row] = await agentUsage([{ ...rec, runtime: "made-up" }], {
      env: f.env,
    });
    expect(row).toMatchObject({
      attributed: false,
      why: "no usage source reads made-up",
    });
  });

  it("keeps counts, never text: no prompt or output reaches what it returns", async () => {
    const f = fixture();
    const s = await mineTranscript(
      claudeCodeSource.agentFiles(token(7), f.env)[0],
    );
    const out = JSON.stringify(s);
    expect(out).not.toMatch(/plan the release|stop polling|curl localhost/);
  });
});

describe("joined on resumeToken (the scorecard metric)", () => {
  it("before: no record carries tokens or an outcome (0%)", () => {
    const f = fixture();
    const recs = listRecords(f.stateDir);
    const before =
      recs.filter((r) => r.usage && r.outcome).length / recs.length;
    expect(before).toBe(0);
  });

  it("after: 11 of 11 agent sessions have attributed tokens and outcome (100%, at least 90%)", async () => {
    const f = fixture({ codex: true });
    const rows = await agentUsage(listRecords(f.stateDir), {
      env: f.env,
      prState: async () => "MERGED",
    });
    expect(rows).toHaveLength(11);
    const pct = attributedPct(rows);
    expect(pct).toBe(100);
    expect(pct).toBeGreaterThanOrEqual(90);
    expect(rows.find((r) => r.agent === "coder")).toMatchObject({
      attributed: true,
      usage: {
        calls: 2,
        input: 130,
        output: 30,
        cacheRead: 90,
        cacheWrite: 0,
        compactions: 0,
      },
    });
    expect(rows.find((r) => r.agent === "agent-2")?.usage?.calls).toBe(6);
    expect(rows.find((r) => r.agent === "agent-1")?.outcome).toEqual({
      wallClockMs: 900_000,
      prOpened: "https://github.com/acme/notes/pull/101",
      prMerged: true,
      prMergeConfirmed: "https://github.com/acme/notes/pull/101",
      testsGreen: true,
    });
  });

  it("`usage agents` saves each agent's usage and outcome in its record", async () => {
    const f = fixture();
    const out: string[] = [];
    expect(
      await cmdUsage(["agents", "--json"], {
        stateDir: () => f.stateDir,
        env: f.env,
        out: (l) => out.push(l),
        err: () => undefined,
        prState: async () => undefined,
      }),
    ).toBe(0);
    expect(JSON.parse(out.join("\n")).attributedPct).toBe(91);
    const recs = listRecords(f.stateDir);
    const after = recs.filter((r) => r.usage && r.outcome).length;
    expect(after).toBe(10);
    expect(recs.find((r) => r.id === "agent-3")?.outcome?.prOpened).toBe(
      "https://github.com/acme/notes/pull/103",
    );
  });
});

describe("`usage agents` with a Codex session", () => {
  it("saves all 11 records and gives 100%, never setting resumeToken", async () => {
    const f = fixture({ codex: true });
    const out: string[] = [];
    expect(
      await cmdUsage(["agents", "--json"], {
        stateDir: () => f.stateDir,
        env: f.env,
        out: (l) => out.push(l),
        err: () => undefined,
        prState: async () => undefined,
      }),
    ).toBe(0);
    expect(JSON.parse(out.join("\n")).attributedPct).toBe(100);
    const recs = listRecords(f.stateDir);
    expect(recs.filter((r) => r.usage && r.outcome).length).toBe(11);
    expect(recs.find((r) => r.id === "coder")?.resumeToken).toBeUndefined();
  });
});

const FIXTURE_T0 = "2026-11-05T09:00:00.000Z";

describe("the weekly report", () => {
  it("computes the numbers to move and writes <date>.json and .md, compared with the last", async () => {
    const f = fixture();
    const usageDir = path.join(f.stateDir, "usage");
    fs.mkdirSync(usageDir, { recursive: true });
    fs.writeFileSync(
      path.join(usageDir, "2026-11-01.json"),
      JSON.stringify({ polls: 4, attributed_pct: 0, calls: 10 }),
    );
    const out: string[] = [];
    expect(
      await cmdUsage(["report", "--days", "7"], {
        stateDir: () => f.stateDir,
        env: f.env,
        now: () => new Date(Date.parse(FIXTURE_T0) + 86_400_000),
        out: (l) => out.push(l),
        err: () => undefined,
        prState: async () => undefined,
      }),
    ).toBe(0);
    const text = out.join("\n");
    expect(text).toMatch(/Compared with 2026-11-01/);
    expect(text).toMatch(/\| polls \| 1 \| 4 \| -3 better \|/);
    expect(text).toMatch(/\| attributed_pct \| 91 \|/);
    expect(text).toMatch(/none of this was sent anywhere/);
    const written = fs
      .readdirSync(usageDir)
      .filter((x) => x !== "2026-11-01.json");
    expect(written.some((x) => x.endsWith(".md"))).toBe(true);
    expect(written.some((x) => x.endsWith(".json"))).toBe(true);
  });

  it("subagents on Opus, context re-reads and corrections, as the miner reported them", async () => {
    const f = fixture();
    const stats = await Promise.all(
      claudeCodeSource.files(0, f.env).map((x) => mineTranscript(x)),
    );
    const m = weeklyMetrics(stats);
    expect(m.subagent_opus_pct).toBe(0);
    expect(m.polls).toBe(1);
    expect(m.correction_pct).toBe(9.1);
    expect(renderReport(m, "2026-11-07")).toMatch(
      /^# Agent usage, week to 2026-11-07/,
    );
  });

  it("--days must be a number of days (exit 2)", async () => {
    const err: string[] = [];
    expect(
      await cmdUsage(["report", "--days", "x"], {
        stateDir: () => "/nonexistent",
        out: () => undefined,
        err: (l) => err.push(l),
      }),
    ).toBe(2);
    expect(err.join("\n")).toMatch(/--days must be a number of days/);
  });
});
