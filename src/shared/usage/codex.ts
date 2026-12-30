import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as readline from "readline";
import { agentFilesDir, type AgentRecord } from "../agents/records.js";
import { PR_URL, commandFacts, type PrMergeClaim } from "./commands.js";
import type { UsageSource } from "./sources.js";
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

function rollouts(roots: readonly string[], since: number): string[] {
  const out = new Set<string>();
  const walk = (dir: string, depth: number) => {
    for (const e of entries(dir)) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 3) walk(p, depth + 1);
      } else if (/^rollout-.*\.jsonl$/.test(e.name)) {
        try {
          if (fs.statSync(p).mtimeMs >= since) out.add(real(p));
        } catch {
          /* empty */
        }
      }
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
  const others = o.records.filter(
    (r) => r.id !== rec.id && r.runtime === rec.runtime && real(r.cwd) === cwd,
  );
  const files: string[] = [];
  let shared = false;
  for (const f of rollouts(
    [codexRoot(o.env), ...(o.stateDir ? [ownRoot(o.stateDir, rec.id)] : [])],
    from,
  )) {
    const s = sessionOf(f);
    if (!s || s.cwd !== cwd || !ranAt(rec, s.start)) continue;
    if (others.some((r) => ranAt(r, s.start))) shared = true;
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
  test?: number;
  merge?: PrMergeClaim | null;
  creates?: boolean;
}

const bump = (m: Record<string, number>, k: string) => {
  m[k] = (m[k] ?? 0) + 1;
};

async function mine(
  file: string,
  opts: { since?: number } = {},
): Promise<TranscriptStats> {
  const r: TranscriptStats = {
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
  const since = opts.since ?? -Infinity;
  const calls = new Map<string, Call>();
  const waiting = new Map<number, Call>();
  const polled = new Map<string, number>();
  let model = "?";
  let total = "";
  let order = 0;
  let lastTest: { at: number; green: boolean } | undefined;
  let lastAt: number | undefined;

  const tokens = (info: Record<string, unknown>, counted: boolean) => {
    const sum = object(info.total_token_usage);
    const last = object(info.last_token_usage);
    const n = (k: string) =>
      typeof last[k] === "number" ? (last[k] as number) : 0;
    if (!sum.total_tokens || !(n("input_tokens") + n("output_tokens"))) return;
    const now = JSON.stringify(sum);
    if (now === total) return;
    total = now;
    if (!counted) return;
    r.calls++;
    r.tokens.input += Math.max(0, n("input_tokens") - n("cached_input_tokens"));
    r.tokens.cacheRead += n("cached_input_tokens");
    r.tokens.output += n("output_tokens");
    bump(r.models, model);
  };

  const called = (type: string, p: Record<string, unknown>) => {
    const name = TOOL_CALLS[type] ?? String(p.name ?? "?");
    bump(r.tools, name);
    const id = String(p.call_id ?? "");
    const args = record(String(p.arguments ?? "")) ?? {};
    if (name === "write_stdin") polled.set(id, Number(args.session_id));
    const cmd = commandOf(name, args);
    const facts = cmd ? commandFacts(cmd) : undefined;
    if (facts?.poll) r.polls++;
    r.sleepSeconds += facts?.sleepSeconds ?? 0;
    calls.set(id, {
      name,
      ...(facts?.test ? { test: order++ } : {}),
      ...(facts ? { merge: facts.merge, creates: facts.creates } : {}),
    });
  };

  const answered = (p: Record<string, unknown>) => {
    const id = String(p.call_id ?? "");
    const out = outputOf(p.output);
    const session = polled.get(id);
    const call =
      (session === undefined ? undefined : waiting.get(session)) ??
      calls.get(id);
    if (!call) return;
    if (out.running !== undefined) waiting.set(out.running, call);
    if (out.exit === undefined) return;
    if (session !== undefined) waiting.delete(session);
    const ok = out.exit === 0;
    if (!ok) bump(r.toolErrors, call.name);
    if (call.test !== undefined && (!lastTest || call.test >= lastTest.at))
      lastTest = { at: call.test, green: ok };
    if (!ok) return;
    if (call.merge) r.prMerges.push(call.merge);
    const url = call.creates ? PR_URL.exec(out.text) : null;
    if (url) r.prOpened = url[0];
  };

  const lines = readline.createInterface({
    input: fs.createReadStream(file, { encoding: "utf-8" }),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    const d = record(line);
    if (!d) continue;
    const p = object(d.payload);
    const at = time(d.timestamp);
    const counted = !(at < since);
    if (d.type === "turn_context" && typeof p.model === "string")
      model = p.model;
    if (d.type === "event_msg" && p.type === "token_count")
      tokens(object(p.info), counted);
    if (!counted) continue;
    if (Number.isFinite(at)) {
      r.first ??= at;
      r.last = at;
      if (lastAt !== undefined && at - lastAt > 0 && at - lastAt < 300_000)
        r.activeSeconds += (at - lastAt) / 1000;
      lastAt = at;
    }
    const type = String(p.type ?? "");
    if (d.type === "compacted") r.compactions++;
    else if (d.type === "event_msg") {
      if (type === "user_message" && p.kind !== "environment_context")
        r.prompts++;
      if (type === "turn_aborted" && p.reason === "interrupted") r.interrupts++;
    } else if (d.type === "response_item") {
      if (
        type === "function_call" ||
        type === "custom_tool_call" ||
        type in TOOL_CALLS
      )
        called(type, p);
      else if (
        type === "function_call_output" ||
        type === "custom_tool_call_output"
      )
        answered(p);
    }
  }
  if (lastTest) r.testsGreen = lastTest.green;
  return r;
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
