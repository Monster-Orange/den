import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  agentFilesDir,
  listRecords,
  purgeRemoved,
  readRecord,
  removeRecord,
  restoreRecord,
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";
import { listRuns } from "../../../src/shared/agents/agent-runs.js";
import { coachBreakdown } from "../../../src/coach/breakdown.js";
import { agentUsage } from "../../../src/shared/usage/report.js";
import { sourceFor, usageSources } from "../../../src/shared/usage/sources.js";
import { cmdUsage } from "../../../src/ui/cli/usage-command.js";
import {
  CODEX_T0,
  at,
  count,
  userItem,
  script,
  done,
  commandItem,
  event,
  exec,
  item,
  model,
  newOutput,
  oldOutput,
  oneCall,
  shell,
  writeSession,
} from "./codex-fixture.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function world() {
  const dir = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-codex-")),
  );
  tmps.push(dir);
  const work = path.join(dir, "work");
  const stateDir = path.join(dir, "state");
  const home = path.join(dir, ".codex");
  fs.mkdirSync(work, { recursive: true });
  const env = { HOME: dir, CODEX_HOME: home };
  const agent = (id: string, more: Partial<AgentRecord> = {}): AgentRecord => {
    const rec: AgentRecord = {
      id,
      persona: "be-dev",
      runtime: "codex",
      workspace: "north",
      cwd: work,
      session: { backend: "den-pty", id },
      sessionName: `acme-north:${id}`,
      startedAt: at(0),
      stoppedAt: at(1000),
      ...more,
    };
    writeRecord(stateDir, rec);
    return rec;
  };
  return { dir, work, stateDir, home, env, agent };
}

const src = () => sourceFor("codex")!;
const sessions = (rec: AgentRecord, w: ReturnType<typeof world>) =>
  src().agentSessions!(rec, {
    records: listRecords(w.stateDir),
    stateDir: w.stateDir,
    env: w.env,
  });
const names = (files: string[]) => files.map((f) => path.basename(f));
const ONE = { input: 100, cached: 40, output: 7 };

describe("check 1: the two sources", () => {
  it("has Claude Code's and Codex's, and codex is read by Codex's", () => {
    expect(usageSources().map((s) => s.id)).toEqual(
      expect.arrayContaining(["claude-code", "codex"]),
    );
    expect(sourceFor("codex")?.id).toBe("codex");
  });
});

describe("check 2: the folder", () => {
  it("is $CODEX_HOME/sessions, else ~/.codex/sessions", () => {
    expect(src().root({ HOME: "/h" })).toBe("/h/.codex/sessions");
    expect(src().root({ HOME: "/h", CODEX_HOME: "/c" })).toBe("/c/sessions");
  });
});

describe("check 3: the join on folder and time", () => {
  it("finds a session in the agent's folder and time, and no other", async () => {
    const w = world();
    const link = path.join(w.dir, "link");
    fs.symlinkSync(w.work, link);
    const rec = w.agent("coder", { cwd: link });
    const mine = writeSession(w.home, { id: "a", cwd: w.work, start: 10 });
    writeSession(w.home, { id: "b", cwd: w.dir, start: 10 });
    writeSession(w.home, { id: "c", cwd: w.work, start: -10 });
    writeSession(w.home, { id: "d", cwd: w.work, start: 2000 });
    expect(names((await sessions(rec, w)).files)).toEqual([
      path.basename(mine),
    ]);
  });
});

describe("check 4: two agents in one folder at once", () => {
  it("gives the session to neither, and each row says why", async () => {
    const w = world();
    const recs = [w.agent("one"), w.agent("two", { startedAt: at(5) })];
    writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: oneCall(11, ONE),
    });
    const rows = await agentUsage(recs, { env: w.env, stateDir: w.stateDir });
    expect(rows.map((r) => [r.agent, r.attributed, r.why])).toEqual([
      ["one", false, "two agents shared this folder"],
      ["two", false, "two agents shared this folder"],
    ]);
  });
});

describe("check 4 holds after a restart and across workspaces", () => {
  const shared = (w: ReturnType<typeof world>) =>
    writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: oneCall(11, ONE),
    });
  const agents = async (
    w: ReturnType<typeof world>,
    cmd: string[],
  ): Promise<unknown> => {
    const out: string[] = [];
    await cmdUsage([...cmd, "--json"], {
      stateDir: () => w.stateDir,
      env: w.env,
      now: () => new Date(CODEX_T0 + 3_600_000),
      out: (l) => out.push(l),
      err: () => undefined,
      prState: async () => undefined,
    });
    return JSON.parse(out.join("\n"));
  };

  it("a restarted agent's earlier run still counts as sharing", async () => {
    const w = world();
    w.agent("one");
    const two = w.agent("two");
    shared(w);
    writeRecord(w.stateDir, {
      ...two,
      startedAt: at(3000),
      stoppedAt: at(4000),
    });
    expect(await agents(w, ["agents"])).toMatchObject({
      agents: [
        { agent: "one", why: "two agents shared this folder" },
        { agent: "two", attributed: false },
      ],
    });
  });

  it("a removed agent's run still counts as sharing", async () => {
    const w = world();
    w.agent("one");
    w.agent("two");
    shared(w);
    removeRecord(w.stateDir, "two");
    expect(await agents(w, ["agents"])).toMatchObject({
      agents: [{ agent: "one", why: "two agents shared this folder" }],
    });
  });

  it("removing an agent that never recorded its end closes its run", async () => {
    const w = world();
    w.agent("one", { stoppedAt: undefined });
    w.agent("two", { stoppedAt: undefined });
    removeRecord(w.stateDir, "two");
    const later = Math.ceil((Date.now() - CODEX_T0) / 1000) + 60;
    const file = writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: later,
    });
    const rec = readRecord(w.stateDir, "one")!;
    expect(names((await sessions(rec, w)).files)).toEqual([
      path.basename(file),
    ]);
  });

  it("undoing a removal opens the running agent's run again", () => {
    const w = world();
    w.agent("two", { stoppedAt: undefined });
    removeRecord(w.stateDir, "two");
    restoreRecord(w.stateDir, "two");
    expect(listRuns(w.stateDir)).toEqual([
      { agent: "two", cwd: w.work, startedAt: at(0) },
    ]);
  });

  it("an agent's next start closes its earlier run that has no end", async () => {
    const w = world();
    const one = w.agent("one");
    w.agent("two", { stoppedAt: undefined });
    w.agent("two", {
      cwd: path.join(w.dir, "elsewhere"),
      startedAt: at(500),
      stoppedAt: undefined,
    });
    const file = writeSession(w.home, { id: "a", cwd: w.work, start: 600 });
    expect(names((await sessions(one, w)).files)).toEqual([
      path.basename(file),
    ]);
  });

  it("dropping a later ended run never leaves an earlier one open", async () => {
    const w = world();
    w.agent("two", { stoppedAt: undefined });
    w.agent("two", { startedAt: at(100), stoppedAt: at(200) });
    removeRecord(w.stateDir, "two");
    purgeRemoved(w.stateDir, 0, Date.now() + 1000);
    w.agent("one", { startedAt: at(1000), stoppedAt: at(2000) });
    writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 1010,
      lines: oneCall(1011, ONE),
    });
    expect(await agents(w, ["agents"])).toMatchObject({
      agents: [{ agent: "one", attributed: true }],
    });
    expect(listRuns(w.stateDir).map((r) => r.agent)).toEqual(["one"]);
  });

  it("another agent's later start doesn't close a run", async () => {
    const w = world();
    w.agent("two", { stoppedAt: undefined });
    w.agent("two", {
      cwd: path.join(w.dir, "elsewhere"),
      startedAt: at(500),
      stoppedAt: undefined,
    });
    const one = w.agent("one", { startedAt: at(100) });
    writeSession(w.home, { id: "a", cwd: w.work, start: 200 });
    expect(await sessions(one, w)).toEqual({
      files: [],
      why: expect.any(String),
    });
  });

  it("keeps a run that a removal which can still be undone needs", async () => {
    const w = world();
    w.agent("three", { stoppedAt: at(20) });
    w.agent("three", { startedAt: at(5000), stoppedAt: at(5001) });
    const two = w.agent("two", { stoppedAt: at(50) });
    writeSession(w.home, { id: "a", cwd: w.work, start: 10 });
    removeRecord(w.stateDir, "two");
    purgeRemoved(w.stateDir);
    restoreRecord(w.stateDir, "two");
    expect(await sessions(two, w)).toEqual({
      files: [],
      why: expect.any(String),
    });
  });

  it("drops a run no agent's sessions can reach, and keeps the others", () => {
    const w = world();
    w.agent("old", { startedAt: at(-900), stoppedAt: at(-800) });
    w.agent("beside", { startedAt: at(-100), stoppedAt: at(50) });
    w.agent("one");
    removeRecord(w.stateDir, "old");
    removeRecord(w.stateDir, "beside");
    purgeRemoved(w.stateDir, 0, Date.now() + 1000);
    expect(
      listRuns(w.stateDir)
        .map((r) => r.agent)
        .sort(),
    ).toEqual(["beside", "one"]);
  });

  it("--workspace still sees an agent of another project, recorded before runs were kept", async () => {
    const w = world();
    w.agent("one");
    w.agent("two", { workspace: "south" });
    fs.rmSync(path.join(w.stateDir, "agent-runs"), { recursive: true });
    shared(w);
    expect(await agents(w, ["agents", "--workspace", "north"])).toMatchObject({
      agents: [{ agent: "one", why: "two agents shared this folder" }],
    });
  });

  it("the weekly report counts an agent's own Codex home", async () => {
    const w = world();
    w.agent("coder");
    const own = path.join(agentFilesDir(w.stateDir, "coder"), "codex-home");
    writeSession(own, {
      id: "b",
      cwd: w.work,
      start: 10,
      lines: oneCall(11, ONE),
    });
    expect(await agents(w, ["report"])).toMatchObject({ calls: 1 });
  });

  it("counts nothing from before the window", async () => {
    const w = world();
    const file = writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: [
        event(11, "user_message", { message: "early" }),
        ...oneCall(12, ONE),
        event(30, "user_message", { message: "late" }),
      ],
    });
    const s = await src().mine(file, { since: CODEX_T0 + 20_000 });
    expect(s).toMatchObject({ calls: 0, prompts: 1 });
  });
});

describe("check 5: an agent's own Codex home", () => {
  it("finds its session once, even when reached by two paths", async () => {
    const w = world();
    const rec = w.agent("coder");
    const own = path.join(agentFilesDir(w.stateDir, "coder"), "codex-home");
    writeSession(w.home, { id: "a", cwd: w.work, start: 10 });
    fs.mkdirSync(own, { recursive: true });
    fs.symlinkSync(path.join(w.home, "sessions"), path.join(own, "sessions"));
    expect((await sessions(rec, w)).files).toHaveLength(1);
  });

  it("finds a session only that home holds", async () => {
    const w = world();
    const rec = w.agent("coder");
    const own = path.join(agentFilesDir(w.stateDir, "coder"), "codex-home");
    const file = writeSession(own, { id: "a", cwd: w.work, start: 10 });
    expect(names((await sessions(rec, w)).files)).toEqual([
      path.basename(file),
    ]);
  });
});

describe("check 6: token events", () => {
  it("skips repeats and empty ones, and a total that drops to zero changes nothing", async () => {
    const w = world();
    const zero = { input: 0, cached: 0, output: 0 };
    const two = { input: 200, cached: 90, output: 17 };
    const file = writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: [
        model(11, "gpt-old"),
        event(11, "token_count", { info: null }),
        count(12, ONE, ONE),
        count(13, ONE, ONE),
        model(14, "gpt-new"),
        count(15, { input: 100, cached: 50, output: 10 }, two),
        count(16, zero, zero),
        count(17, { input: 100, cached: 50, output: 10 }, two),
      ],
    });
    const s = await src().mine(file);
    expect(s.calls).toBe(2);
    expect(s.tokens).toEqual({
      input: 110,
      output: 17,
      cacheRead: 90,
      cacheWrite: 0,
    });
    expect(s.models).toEqual({ "gpt-old": 1, "gpt-new": 1 });
  });
});

describe("check 7: tools, errors, tests and pull requests", () => {
  it("reads both command shapes and both exit code shapes", async () => {
    const w = world();
    const url = "https://github.com/acme/notes/pull/7";
    const file = writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: [
        shell(11, "1", ["bash", "-lc", "npm test"]),
        oldOutput(12, "1", 1),
        exec(13, "2", "sleep 30 && gh pr create --fill"),
        newOutput(14, "2", 0, url),
        exec(15, "3", "npm test"),
        newOutput(16, "3", 0),
        shell(17, "4", ["gh", "pr", "merge", "7", "--squash"]),
        oldOutput(18, "4", 0),
        item(19, "custom_tool_call", { name: "apply_patch", call_id: "5" }),
        item(20, "custom_tool_call_output", {
          call_id: "5",
          output: JSON.stringify({ metadata: { exit_code: 2 } }),
        }),
        item(21, "web_search_call"),
        item(22, "tool_search_call", { call_id: "6" }),
      ],
    });
    const s = await src().mine(file);
    expect(s.tools).toEqual({
      shell: 2,
      exec_command: 2,
      apply_patch: 1,
      web_search: 1,
      tool_search: 1,
    });
    expect(s.toolErrors).toEqual({ shell: 1, apply_patch: 1 });
    expect(s).toMatchObject({
      polls: 1,
      sleepSeconds: 30,
      testsGreen: true,
      prOpened: url,
      prMerges: [{ ref: "7" }],
    });
  });

  it("takes a long command's result from the call that waited for it", async () => {
    const w = world();
    const file = writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: [
        exec(11, "1", "npm test"),
        item(12, "function_call_output", {
          call_id: "1",
          output: "Process running with session ID 42\nOutput:\n",
        }),
        item(13, "function_call", {
          name: "write_stdin",
          call_id: "2",
          arguments: JSON.stringify({ session_id: 42, chars: "" }),
        }),
        newOutput(14, "2", 1),
      ],
    });
    const s = await src().mine(file);
    expect(s.testsGreen).toBe(false);
    expect(s.toolErrors).toEqual({ exec_command: 1 });
  });

  it("counts prompts, interrupts and each compaction once", async () => {
    const w = world();
    const file = writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: [
        event(11, "user_message", { kind: "environment_context" }),
        event(12, "user_message", { kind: "plain", message: "go" }),
        event(13, "user_message", { message: "again" }),
        event(14, "turn_aborted", { reason: "interrupted" }),
        event(15, "turn_aborted", { reason: "replaced" }),
        { timestamp: at(16), type: "compacted", payload: {} },
        event(17, "context_compacted"),
      ],
    });
    expect(await src().mine(file)).toMatchObject({
      prompts: 2,
      interrupts: 1,
      compactions: 1,
      first: CODEX_T0 + 10_000,
      last: CODEX_T0 + 17_000,
    });
  });
});

describe("Codex 0.180: item_completed events", () => {
  const session = async (lines: ReturnType<typeof oneCall>) => {
    const w = world();
    return src().mine(
      writeSession(w.home, { id: "a", cwd: w.work, start: 10, lines }),
    );
  };

  it("counts prompts, command results, tests and pull requests", async () => {
    const url = "https://github.com/acme/notes/pull/8";
    const s = await session([
      userItem(11, "go"),
      script(12, "1"),
      commandItem(13, "exec-1", "false", 1),
      script(14, "2"),
      commandItem(15, "exec-2", "sleep 5 && npm test", 1),
      commandItem(16, "exec-3", "gh pr create --fill", 0, url),
      commandItem(17, "exec-4", "gh pr merge 8", 0),
      done(18, { type: "AgentMessage", content: [] }),
      userItem(19, "go"),
    ]);
    expect(s).toMatchObject({
      prompts: 2,
      tools: { exec: 2 },
      toolErrors: { exec: 2 },
      polls: 1,
      sleepSeconds: 5,
      testsGreen: false,
      prOpened: url,
      prMerges: [{ ref: "8" }],
    });
  });

  it("counts one error for a script, however many of its commands fail", async () => {
    const s = await session([
      script(11, "1"),
      commandItem(12, "exec-1", "false", 1),
      commandItem(13, "exec-2", "false", 1),
      commandItem(14, "exec-3", "false", 1),
      script(15, "2"),
      commandItem(16, "exec-4", "false", 1),
    ]);
    expect(s.tools).toEqual({ exec: 2 });
    expect(s.toolErrors).toEqual({ exec: 2 });
  });

  it("counts each prompt and command once when both forms are there", async () => {
    const s = await session([
      event(11, "user_message", { message: "go" }),
      userItem(11, "go"),
      userItem(12, "more"),
      event(12, "user_message", { message: "more" }),
      exec(13, "call-1", "sleep 5 && npm test"),
      commandItem(14, "call-1", "sleep 5 && npm test", 1),
      newOutput(14, "call-1", 1),
      shell(15, "call-2", ["bash", "-lc", "false"]),
      commandItem(16, "exec-9", "false", 1),
      oldOutput(16, "call-2", 1),
    ]);
    expect(s).toMatchObject({
      prompts: 2,
      tools: { exec_command: 1, shell: 1 },
      toolErrors: { exec_command: 1, shell: 1 },
      polls: 1,
      sleepSeconds: 5,
      testsGreen: false,
    });
  });

  it("returns no prompt, command or output from them", async () => {
    const s = await session([
      userItem(11, "SECRET-PROMPT"),
      commandItem(12, "exec-1", "npm test SECRET-COMMAND", 1, "SECRET-OUTPUT"),
    ]);
    expect(JSON.stringify(s)).not.toMatch(/SECRET/);
  });
});

describe("check 8: counts, never text", () => {
  it("returns no prompt, command or output", async () => {
    const w = world();
    const file = writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: [
        event(11, "user_message", { message: "SECRET-PROMPT" }),
        exec(12, "1", "npm test SECRET-COMMAND"),
        newOutput(13, "1", 1, "SECRET-OUTPUT"),
      ],
    });
    expect(JSON.stringify(await src().mine(file))).not.toMatch(/SECRET/);
  });
});

describe("check 9: a Codex agent's numbers show", () => {
  const session = (w: ReturnType<typeof world>) =>
    writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: oneCall(11, ONE),
    });

  it("in `usage agents`, leaving resumeToken unset in the record", async () => {
    const w = world();
    w.agent("coder");
    session(w);
    const out: string[] = [];
    await cmdUsage(["agents", "--json"], {
      stateDir: () => w.stateDir,
      env: w.env,
      out: (l) => out.push(l),
      err: () => undefined,
      prState: async () => undefined,
    });
    expect(JSON.parse(out.join("\n")).agents[0]).toMatchObject({
      agent: "coder",
      attributed: true,
      transcripts: 1,
      usage: { calls: 1, input: 60, cacheRead: 40, output: 7 },
    });
    const rec = readRecord(w.stateDir, "coder")!;
    expect(rec.usage?.calls).toBe(1);
    expect(rec.resumeToken).toBeUndefined();
  });

  it("in Coach, though the agent has no saved conversation", async () => {
    const w = world();
    const rec = w.agent("coder");
    session(w);
    const report = await coachBreakdown([rec], {
      stateDir: w.stateDir,
      env: w.env,
      days: 7,
      now: CODEX_T0 + 3_600_000,
    });
    expect(report.agents[0]).toMatchObject({
      agent: "coder",
      transcripts: 1,
      conversations: { inWindow: 1, total: 1 },
      metrics: { calls: 1 },
    });
    expect(report.agents[0].why).toBeUndefined();
    expect(readRecord(w.stateDir, "coder")!.resumeToken).toBeUndefined();
  });

  it("in the weekly report, from the shared folder and an agent's own home", () => {
    const w = world();
    session(w);
    const own = path.join(agentFilesDir(w.stateDir, "other"), "codex-home");
    writeSession(own, { id: "b", cwd: w.work, start: 10 });
    expect(src().files(0, w.env, w.stateDir)).toHaveLength(2);
  });
});

describe("check 10: a damaged or unknown line", () => {
  it("is skipped, and the rest of the file counts", async () => {
    const w = world();
    const file = writeSession(w.home, {
      id: "a",
      cwd: w.work,
      start: 10,
      lines: [
        "{not json",
        "null",
        '["x"]',
        { timestamp: at(11), type: "something_new", payload: 5 },
        ...oneCall(12, ONE),
      ],
    });
    expect((await src().mine(file)).calls).toBe(1);
  });
});
