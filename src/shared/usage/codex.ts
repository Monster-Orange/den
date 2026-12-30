import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as readline from "readline";
import { agentFilesDir, type AgentRecord } from "../agents/records.js";
import { listRuns, type AgentRun } from "../agents/agent-runs.js";
import { PR_URL, commandFacts, type PrMergeClaim } from "./commands.js";
import type { UsageSource } from "./source-type.js";
import type { TranscriptStats } from "./transcript.js";

const SHARED_FOLDER = "two agents shared this folder";
const HEAD_MAX = 4 * 1024 * 1024;
const TOOL_CALLS: Record<string, string> = {
  web_search_call: "web_search",
  tool_search_call: "tool_search",
};

function codexRoot(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.CODEX_HOME || path.join(env.HOME || os.homedir(), ".codex");
  return path.join(home, "sessions");
}

const ownRoot = (stateDir: string, id: string) =>
  path.join(agentFilesDir(stateDir, id), "codex-home", "sessions");

function entries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function real(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function changed(file: string, since: number): boolean {
  try {
    return fs.statSync(file).mtimeMs >= since;
  } catch {
    return false;
  }
}

function rollouts(roots: readonly string[], since: number): string[] {
  const out = new Set<string>();
  const walk = (dir: string, depth: number) => {
    for (const e of entries(dir)) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 3) walk(p, depth + 1);
      } else if (/^rollout-.*\.jsonl$/.test(e.name) && changed(p, since))
        out.add(real(p));
    }
  };
  for (const root of roots) walk(real(root), 0);
  return [...out].sort();
}

function firstLine(file: string): string {
  const parts: Buffer[] = [];
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const chunk = Buffer.alloc(64 * 1024);
    for (let size = 0; size < HEAD_MAX; ) {
      const n = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (!n) break;
      const end = chunk.subarray(0, n).indexOf(10);
      parts.push(Buffer.from(chunk.subarray(0, end < 0 ? n : end)));
      if (end >= 0) break;
      size += n;
    }
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return Buffer.concat(parts).toString("utf-8");
}

function record(line: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(line);
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

const time = (v: unknown): number =>
  typeof v === "string" ? Date.parse(v) : NaN;

function sessionOf(file: string): { cwd: string; start: number } | null {
  const d = record(firstLine(file));
  if (d?.type !== "session_meta") return null;
  const p = object(d.payload);
  const start = time(p.timestamp ?? d.timestamp);
  return typeof p.cwd === "string" && Number.isFinite(start)
    ? { cwd: real(p.cwd), start }
    : null;
}

function ranWhen(rec: AgentRecord): { from: number; to: number } {
  const end = Date.parse(
    rec.stoppedAt ?? rec.endedAt ?? rec.interruptedAt ?? "",
  );
  return {
    from: Date.parse(rec.startedAt),
    to: Number.isFinite(end) ? end : Infinity,
  };
}

const ranAt = (rec: AgentRecord, t: number) => {
  const { from, to } = ranWhen(rec);
  return t >= from && t < to;
};

function othersRunning(
  rec: AgentRecord,
  records: readonly AgentRecord[],
  stateDir: string | undefined,
): (t: number) => boolean {
  const cwd = real(rec.cwd);
  const live = records.filter(
    (r) => r.id !== rec.id && r.runtime === rec.runtime && real(r.cwd) === cwd,
  );
  const runs = stateDir ? listRuns(stateDir) : [];
  const past = runs.filter((r) => r.agent !== rec.id && real(r.cwd) === cwd);
  const endOf = (run: AgentRun): number => {
    if (run.endedAt) return Date.parse(run.endedAt);
    const later = runs
      .filter((r) => r.agent === run.agent)
      .map((r) => Date.parse(r.startedAt))
      .filter((t) => t > Date.parse(run.startedAt));
    return later.length ? Math.min(...later) : Infinity;
  };
  return (t) =>
    live.some((r) => ranAt(r, t)) ||
    past.some((r) => t >= Date.parse(r.startedAt) && t < endOf(r));
}

async function agentSessions(
  rec: AgentRecord,
  o: {
    records: readonly AgentRecord[];
    stateDir?: string;
    env?: NodeJS.ProcessEnv;
  },
): Promise<{ files: string[]; why?: string }> {
  const { from } = ranWhen(rec);
  if (!Number.isFinite(from)) return { files: [] };
  const cwd = real(rec.cwd);
  const another = othersRunning(rec, o.records, o.stateDir);
  const files: string[] = [];
  let shared = false;
  for (const f of rollouts(
    [codexRoot(o.env), ...(o.stateDir ? [ownRoot(o.stateDir, rec.id)] : [])],
    from,
  )) {
    const s = sessionOf(f);
    if (!s || s.cwd !== cwd || !ranAt(rec, s.start)) continue;
    if (another(s.start)) shared = true;
    else files.push(f);
  }
  return { files, ...(!files.length && shared ? { why: SHARED_FOLDER } : {}) };
}

function commandOf(name: string, args: Record<string, unknown>): string {
  if (name === "exec_command") return String(args.cmd ?? "");
  if (name !== "shell" || !Array.isArray(args.command)) return "";
  const c = args.command.map(String);
  return c.length === 3 && /(^|\/)(ba|z)?sh$/.test(c[0]) && /^-l?c$/.test(c[1])
    ? c[2]
    : c.join(" ");
}

function outputOf(raw: unknown): {
  text: string;
  exit?: number;
  running?: number;
} {
  const text = typeof raw === "string" ? raw : "";
  const json = text.startsWith("{") ? record(text) : null;
  if (json) {
    const code = object(json.metadata).exit_code;
    return {
      text: String(json.output ?? ""),
      ...(typeof code === "number" ? { exit: code } : {}),
    };
  }
  const head = text.split("\nOutput:\n", 1)[0];
  const exit = /Process exited with code (-?\d+)/.exec(head);
  const running = /Process running with session ID (\d+)/.exec(head);
  return {
    text,
    ...(exit ? { exit: Number(exit[1]) } : {}),
    ...(running ? { running: Number(running[1]) } : {}),
  };
}

interface Call {
  name: string;
  inScript?: boolean;
  test?: number;
  merge?: PrMergeClaim | null;
  creates?: boolean;
}

const bump = (m: Record<string, number>, k: string) => {
  m[k] = (m[k] ?? 0) + 1;
};

function emptyStats(file: string): TranscriptStats {
  return {
    file,
    subagent: false,
    calls: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    models: {},
    tools: {},
    toolErrors: {},
    denials: 0,
    polls: 0,
    sleepSeconds: 0,
    compactions: 0,
    prompts: 0,
    corrections: 0,
    interrupts: 0,
    agentSpawns: 0,
    activeSeconds: 0,
    prMerges: [],
  };
}

class Twins {
  private readonly left = new Map<string, number>();

  seen(form: "a" | "b", text: string): boolean {
    const hash = createHash("sha256").update(text).digest("hex");
    const other = `${form === "a" ? "b" : "a"}:${hash}`;
    const waiting = this.left.get(other) ?? 0;
    if (waiting) {
      this.left.set(other, waiting - 1);
      return true;
    }
    const own = `${form}:${hash}`;
    this.left.set(own, (this.left.get(own) ?? 0) + 1);
    return false;
  }
}

const textOf = (content: unknown): string =>
  Array.isArray(content)
    ? content.map((c) => String(object(c).text ?? "")).join("\n")
    : "";

class Session {
  private readonly calls = new Map<string, Call>();
  private readonly waiting = new Map<number, Call>();
  private readonly polled = new Map<string, number>();
  private readonly prompts = new Twins();
  private readonly commands = new Twins();
  private script = "exec_command";
  private failedScript = false;
  private model = "?";
  private total = "";
  private order = 0;
  private lastTest: { at: number; green: boolean } | undefined;
  private lastAt: number | undefined;
  private readonly r: TranscriptStats;

  constructor(
    file: string,
    private readonly since: number,
  ) {
    this.r = emptyStats(file);
  }

  read(d: Record<string, unknown>): void {
    const p = object(d.payload);
    const at = time(d.timestamp);
    const counted = !(at < this.since);
    const type = String(p.type ?? "");
    if (d.type === "turn_context" && typeof p.model === "string")
      this.model = p.model;
    if (d.type === "event_msg" && type === "token_count")
      this.tokens(object(p.info), counted);
    if (!counted) return;
    if (Number.isFinite(at)) this.seenAt(at);
    if (d.type === "compacted") this.r.compactions++;
    else if (d.type === "event_msg") this.event(type, p);
    else if (d.type === "response_item") this.item(type, p);
  }

  stats(): TranscriptStats {
    if (this.lastTest) this.r.testsGreen = this.lastTest.green;
    return this.r;
  }

  private seenAt(at: number): void {
    this.r.first ??= at;
    this.r.last = at;
    const gap = at - (this.lastAt ?? at);
    if (gap > 0 && gap < 300_000) this.r.activeSeconds += gap / 1000;
    this.lastAt = at;
  }

  private event(type: string, p: Record<string, unknown>): void {
    if (type === "user_message" && p.kind !== "environment_context")
      this.prompted("a", String(p.message ?? ""));
    if (type === "item_completed") this.completed(object(p.item));
    if (type === "turn_aborted" && p.reason === "interrupted")
      this.r.interrupts++;
  }

  private prompted(form: "a" | "b", text: string): void {
    if (!this.prompts.seen(form, text)) this.r.prompts++;
  }

  private completed(it: Record<string, unknown>): void {
    if (it.type === "UserMessage") this.prompted("b", textOf(it.content));
    if (it.type !== "CommandExecution") return;
    const cmd = commandOf("shell", { command: it.command });
    if (this.calls.has(String(it.id ?? "")) || this.commands.seen("b", cmd))
      return;
    const call = this.commanded(this.script, cmd);
    if (this.script === "exec") call.inScript = true;
    if (typeof it.exit_code === "number")
      this.finished(
        call,
        it.exit_code === 0,
        String(it.aggregated_output ?? ""),
      );
  }

  private commanded(name: string, cmd: string): Call {
    const facts = cmd ? commandFacts(cmd) : undefined;
    if (facts?.poll) this.r.polls++;
    this.r.sleepSeconds += facts?.sleepSeconds ?? 0;
    return {
      name,
      ...(facts?.test ? { test: this.order++ } : {}),
      ...(facts ? { merge: facts.merge, creates: facts.creates } : {}),
    };
  }

  private item(type: string, p: Record<string, unknown>): void {
    if (
      type === "function_call" ||
      type === "custom_tool_call" ||
      type in TOOL_CALLS
    )
      this.called(type, p);
    else if (
      type === "function_call_output" ||
      type === "custom_tool_call_output"
    )
      this.answered(p);
  }

  private tokens(info: Record<string, unknown>, counted: boolean): void {
    const sum = object(info.total_token_usage);
    const last = object(info.last_token_usage);
    const n = (k: string) =>
      typeof last[k] === "number" ? (last[k] as number) : 0;
    if (!sum.total_tokens || !(n("input_tokens") + n("output_tokens"))) return;
    const now = JSON.stringify(sum);
    if (now === this.total) return;
    this.total = now;
    if (!counted) return;
    this.r.calls++;
    this.r.tokens.input += Math.max(
      0,
      n("input_tokens") - n("cached_input_tokens"),
    );
    this.r.tokens.cacheRead += n("cached_input_tokens");
    this.r.tokens.output += n("output_tokens");
    bump(this.r.models, this.model);
  }

  private called(type: string, p: Record<string, unknown>): void {
    const name = TOOL_CALLS[type] ?? String(p.name ?? "?");
    bump(this.r.tools, name);
    const id = String(p.call_id ?? "");
    const args = record(String(p.arguments ?? "")) ?? {};
    if (name === "write_stdin") this.polled.set(id, Number(args.session_id));
    if (name === "exec") {
      this.script = name;
      this.failedScript = false;
    }
    const cmd = commandOf(name, args);
    if (cmd && this.commands.seen("a", cmd)) this.calls.set(id, { name: "" });
    else this.calls.set(id, this.commanded(name, cmd));
  }

  private answered(p: Record<string, unknown>): void {
    const id = String(p.call_id ?? "");
    const out = outputOf(p.output);
    const session = this.polled.get(id);
    const call =
      (session === undefined ? undefined : this.waiting.get(session)) ??
      this.calls.get(id);
    if (!call?.name) return;
    if (out.running !== undefined) this.waiting.set(out.running, call);
    if (out.exit === undefined) return;
    if (session !== undefined) this.waiting.delete(session);
    this.finished(call, out.exit === 0, out.text);
  }

  private finished(call: Call, ok: boolean, text: string): void {
    if (!ok && !(call.inScript && this.failedScript))
      bump(this.r.toolErrors, call.name);
    if (!ok && call.inScript) this.failedScript = true;
    const latest = !this.lastTest || (call.test ?? -1) >= this.lastTest.at;
    if (call.test !== undefined && latest)
      this.lastTest = { at: call.test, green: ok };
    if (!ok) return;
    if (call.merge) this.r.prMerges.push(call.merge);
    const url = call.creates ? PR_URL.exec(text) : null;
    if (url) this.r.prOpened = url[0];
  }
}

async function mine(
  file: string,
  opts: { since?: number } = {},
): Promise<TranscriptStats> {
  const session = new Session(file, opts.since ?? -Infinity);
  const lines = readline.createInterface({
    input: fs.createReadStream(file, { encoding: "utf-8" }),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    const d = record(line);
    if (d) session.read(d);
  }
  return session.stats();
}

export const codexSource: UsageSource = {
  id: "codex",
  runtimes: ["codex"],
  root: codexRoot,
  agentFiles: () => [],
  agentSessions,
  files(since, env, stateDir) {
    const own = stateDir
      ? entries(path.join(stateDir, "agent-files")).map((e) =>
          ownRoot(stateDir, e.name),
        )
      : [];
    return rollouts([codexRoot(env), ...own], since);
  },
  mine,
};
