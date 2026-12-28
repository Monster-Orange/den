import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { writeFileAtomic } from "../atomic-write.js";

export const STALE_MS = 60_000;
export const ASK_NO_ANSWER_MS = 30 * 60_000;
export const ASK_TEXT_MAX = 2_000;

export interface ProjectFact {
  project: string;
  lead?: string;
  running: boolean;
  agents?: string[];
}

export interface DenEntry {
  den: string;
  projects: ProjectFact[];
  at: number;
}

export interface OpenAsk extends AskRecord {
  handed?: boolean;
}

export interface AskRecord {
  id: string;
  from: { den: string; agent: string; project: string };
  to: { den: string; project: string; lead: string; named?: boolean };
  text: string;
  why: string;
  ref?: string;
  at: number;
}

export type AnswerOutcome = "done" | "refused" | "held" | "no_answer";

export interface AnswerRecord {
  id: string;
  from: { den: string; agent: string };
  to: { den: string; agent: string };
  outcome: AnswerOutcome;
  code?: string;
  text: string;
  at: number;
}

export type Resolved =
  | { ok: true; den: string; lead: string; named?: boolean }
  | {
      ok: false;
      code:
        | "no_such_project"
        | "own_den"
        | "ambiguous_project"
        | "no_lead"
        | "lead_not_running"
        | "agent_not_running"
        | "cannot_name_agent";
      agents?: string[];
    };

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

function token(v: string, what: string): string {
  if (!TOKEN.test(v) || v.includes(".."))
    throw new Error(`den-ask: ${what} is not a plain token`);
  return v;
}

export function denIdOf(cli: string, stateDir: string): string {
  const h = crypto
    .createHash("sha1")
    .update(path.resolve(stateDir))
    .digest("hex")
    .slice(0, 6);
  const name = cli
    .replace(/[^A-Za-z0-9._-]/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[^A-Za-z0-9]+/, "");
  return `${name.slice(0, 40) || "den"}-${h}`;
}

export function askDir(env: NodeJS.ProcessEnv = process.env): string {
  const set = env.DEN_ASK_DIR?.trim();
  if (set) return path.resolve(set);
  const home = env.HOME?.trim() || os.homedir();
  if (process.platform === "darwin")
    return path.join(home, "Library", "Application Support", "den", "asks");
  const xdg = env.XDG_STATE_HOME?.trim();
  return path.join(xdg || path.join(home, ".local", "state"), "den", "asks");
}

function writeAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomic(file, JSON.stringify(value), { mode: 0o600 });
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

function jsonFiles(folder: string): string[] {
  try {
    return fs
      .readdirSync(folder)
      .filter((n) => n.endsWith(".json"))
      .map((n) => path.join(folder, n));
  } catch {
    return [];
  }
}

function asEntry(v: unknown): DenEntry | null {
  const e = v as DenEntry | null;
  if (
    !e ||
    typeof e.den !== "string" ||
    typeof e.at !== "number" ||
    !Array.isArray(e.projects)
  )
    return null;
  return {
    den: e.den,
    projects: e.projects
      .filter((p) => p && typeof p.project === "string")
      .map((p) => ({
        project: p.project,
        ...(typeof p.lead === "string" ? { lead: p.lead } : {}),
        running: p.running === true,
        ...(Array.isArray(p.agents)
          ? {
              agents: p.agents.filter(
                (a) => typeof a === "string" && TOKEN.test(a),
              ),
            }
          : {}),
      })),
    at: e.at,
  };
}

export function publishDen(dir: string, entry: DenEntry): void {
  writeAtomic(path.join(dir, "dens", `${token(entry.den, "den")}.json`), {
    den: entry.den,
    projects: entry.projects,
    at: entry.at,
  });
}

export function liveDens(dir: string, now: number): DenEntry[] {
  const out: DenEntry[] = [];
  for (const file of jsonFiles(path.join(dir, "dens"))) {
    const e = asEntry(readJson(file));
    if (!e) continue;
    if (now - e.at > STALE_MS) {
      fs.rmSync(file, { force: true });
      continue;
    }
    out.push(e);
  }
  return out.sort((a, b) => a.den.localeCompare(b.den));
}

export function resolveLead(
  dens: readonly DenEntry[],
  project: string,
  self: string,
  agent?: string,
): Resolved {
  const has = dens.filter((d) => d.projects.some((p) => p.project === project));
  if (has.length === 0) return { ok: false, code: "no_such_project" };
  const others = has.filter((d) => d.den !== self);
  if (others.length === 0) return { ok: false, code: "own_den" };
  if (others.length > 1) return { ok: false, code: "ambiguous_project" };
  const den = others[0]!;
  const p = den.projects.find((x) => x.project === project)!;
  if (agent) {
    if (p.agents?.includes(agent))
      return { ok: true, den: den.den, lead: agent, named: true };
    if (p.agents)
      return { ok: false, code: "agent_not_running", agents: p.agents };
    if (agent !== p.lead) return { ok: false, code: "cannot_name_agent" };
  }
  if (!p.lead)
    return {
      ok: false,
      code: "no_lead",
      ...(p.agents?.length ? { agents: p.agents } : {}),
    };
  if (!p.running) return { ok: false, code: "lead_not_running" };
  return { ok: true, den: den.den, lead: p.lead };
}

const fileOf = (dir: string, kind: string, den: string, id: string) =>
  path.join(dir, kind, token(den, "den"), `${token(id, "id")}.json`);

function listAll<T>(dir: string, kind: string, den: string): T[] {
  return jsonFiles(path.join(dir, kind, token(den, "den")))
    .map((f) => readJson(f) as (T & { at?: number }) | null)
    .filter((v): v is T & { at?: number } => !!v)
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

export function sendAsk(dir: string, ask: AskRecord): void {
  token(ask.id, "id");
  token(ask.from.den, "den");
  token(ask.to.den, "den");
  writeAtomic(fileOf(dir, "pending", ask.from.den, ask.id), ask);
  writeAtomic(fileOf(dir, "inbox", ask.to.den, ask.id), ask);
}

export const listAsks = (dir: string, den: string): AskRecord[] =>
  listAll<AskRecord>(dir, "inbox", den);

export function dropAsk(dir: string, den: string, id: string): void {
  fs.rmSync(fileOf(dir, "inbox", den, id), { force: true });
}

const answerName = (a: AnswerRecord) => `${a.id}.${a.at}.${a.outcome}`;

export function writeAnswer(dir: string, answer: AnswerRecord): void {
  writeAtomic(
    fileOf(dir, "answers", answer.to.den, answerName(answer)),
    answer,
  );
}

export const listAnswers = (dir: string, den: string): AnswerRecord[] =>
  listAll<AnswerRecord>(dir, "answers", den);

export function dropAnswer(dir: string, a: AnswerRecord): void {
  fs.rmSync(fileOf(dir, "answers", a.to.den, answerName(a)), { force: true });
}

export function listPending(dir: string, den: string): AskRecord[] {
  return jsonFiles(path.join(dir, "pending", token(den, "den")))
    .map((f) => readJson(f) as AskRecord | null)
    .filter((a): a is AskRecord => !!a);
}

export function clearPending(dir: string, den: string, id: string): void {
  fs.rmSync(fileOf(dir, "pending", den, id), { force: true });
}

export function markOpen(dir: string, den: string, ask: OpenAsk): void {
  writeAtomic(fileOf(dir, "open", den, ask.id), ask);
}

export function readOpen(dir: string, den: string, id: string): OpenAsk | null {
  return readJson(fileOf(dir, "open", den, id)) as OpenAsk | null;
}

export function closeOpen(dir: string, den: string, id: string): void {
  fs.rmSync(fileOf(dir, "open", den, id), { force: true });
}

export interface AskLogLine {
  at: number;
  code:
    | "ask_sent"
    | "ask_delivered"
    | "ask_refused"
    | "ask_answered"
    | "ask_no_answer"
    | "ask_expired"
    | "ask_error"
    | "ask_replied";
  id: string;
  agent: string;
  detail?: string;
}

export function appendLog(dir: string, den: string, line: AskLogLine): void {
  const file = path.join(dir, "log", `${token(den, "den")}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.appendFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
}

export function readLog(dir: string, den: string): AskLogLine[] {
  try {
    return fs
      .readFileSync(
        path.join(dir, "log", `${token(den, "den")}.jsonl`),
        "utf-8",
      )
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as AskLogLine);
  } catch {
    return [];
  }
}
