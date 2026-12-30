import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "../shared/agents/records.js";
import type { CoachAgentRow, CoachReport, CoachWindow } from "./breakdown.js";
import type { FindingThresholds } from "./settings.js";
import { replied, sendKey } from "./asks.js";
import { flagHidden, homeShort } from "./hidden-paths.js";

export type FindingKind =
  | "subagent_opus"
  | "subagent_fork"
  | "polling"
  | "no_rotation"
  | "denials"
  | "transcript_size"
  | "ask_r12"
  | "ask_wait"
  | "msg_repeat"
  | "msg_no_reply"
  | "repeat_ask"
  | "trivial_ask"
  | "relay";

export interface FindingSample {
  at: string;
  text: string;
  problems: string[];
}

export interface CoachFinding {
  id: string;
  kind: FindingKind;
  agent: string;
  workspace: string;
  title: string;
  evidence: Record<string, number>;
  proposal: string;
  window: CoachWindow;
  samples?: FindingSample[];
  persona?: string;
  apply?: CoachApply;
  refused?: RefusedAction[];
}

export interface RefusedAction {
  label: string;
  rule?: string;
  n: number;
  paths?: (string | { path: string; hidden?: true })[];
}

export interface CoachApply {
  action: "persona_update";
  args: Record<string, unknown>;
  change: string;
  reversible: string;
  add?: string;
  files?: true;
  copy?: boolean;
}

export interface CoachPersona {
  instructions: string;
  allowedCommands: string[];
  shipped: boolean;
  subagentModel?: string;
}

export type PersonaOf = (id: string, ws: string) => CoachPersona | null;

const times = (n: number): string => `${n} ${n === 1 ? "time" : "times"}`;

const APPLY_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const INSTRUCTIONS: Partial<Record<FindingKind, string>> = {
  subagent_fork:
    "- Use a general-purpose subagent, not a fork, for searches and checks; fork only when the full context is truly needed.",
  ask_r12:
    "- When you ask your person something, use short sentences.\n- Explain every ID you name.\n- Ask each decision as a numbered yes/no question, one question per number.",
  polling:
    "- Don't poll with sleep or a loop. Run long jobs in the background and wait to be told they ended.",
  msg_repeat:
    "- Send another agent a message once, then wait to be told. Don't resend the same text. If no reply comes, check that the other agent is running, then say something new or ask your person.",
  ask_wait:
    "- Before you ask your person, check whether another agent owns the answer, and ask that agent. Put what you must ask into one message, as numbered yes/no questions, so one answer unblocks you.",
  repeat_ask:
    "- Write down each task your person gives you, so you can find it again. When your person corrects you, say how you won't repeat the mistake, and turn it into a rule, a test or a hook.",
  trivial_ask:
    "- Decide small calls yourself and say what you chose. Ask your person only what is theirs to decide: spending, anything public, anything hard to undo.",
  relay:
    "- When you pass a request on, say whose request it is. Send a person's decision to another agent only after the person has made it.",
};

interface Applicable {
  kind: string;
  persona?: unknown;
  workspace?: unknown;
  refused?: RefusedAction[];
}

const OWN_WAY: Record<string, string> = {
  cd: "- Use absolute paths; don't cd.",
  sleep: "- Wait with a background command or Monitor, never sleep.",
};

function withoutAllowed(text: string, rules: readonly string[]): string {
  const off = new Set(rules.map(named));
  return text
    .split("\n")
    .flatMap((line) => {
      const list = line.includes("stop asking")
        ? line.match(/`[^`]*`(?:, `[^`]*`)*/)?.[0]
        : undefined;
      if (!list) return [line];
      const left = list.split(", ").filter((x) => !off.has(x));
      return left.length ? [line.replace(list, () => left.join(", "))] : [];
    })
    .join("\n");
}

const FILES_LINE = "- No setting can open these files";

const BARE_TOOL = /^(?:[A-Z]|mcp__)/;

const named = (s: string) => `\`${s.replace(/`/g, "")}\``;

function deniedChange(
  refused: RefusedAction[],
  allow: readonly string[],
  now: CoachPersona,
) {
  const rules = refused.flatMap((r) =>
    r.rule && allow.includes(r.rule) && !now.allowedCommands.includes(r.rule)
      ? [r.rule]
      : [],
  );
  const told = now.instructions.includes("<!-- coach:denials -->");
  const said = (s: string) => told && now.instructions.includes(named(s));
  const left = refused.filter((r) => {
    if (
      r.rule &&
      (allow.includes(r.rule) || now.allowedCommands.includes(r.rule))
    )
      return false;
    const own = OWN_WAY[r.label];
    return own
      ? !now.instructions.includes(own)
      : !BARE_TOOL.test(r.label) && !said(r.label);
  });
  const stop = left.filter((r) => !OWN_WAY[r.label]).map((r) => named(r.label));
  const files = refused
    .flatMap((r) => r.paths ?? [])
    .flatMap((x) => (typeof x !== "string" && x.hidden ? [x.path] : []))
    .filter((x) => !said(homeShort(x)))
    .map((x) => named(homeShort(x)));
  const lines = left.flatMap((r) => OWN_WAY[r.label] ?? []);
  if (stop.length)
    lines.push(
      `- These are refused here, so stop asking for them: ${stop.join(", ")}. Find another way, or ask your person.`,
    );
  return {
    rules,
    text: lines.join("\n"),
    files: files.length
      ? `${FILES_LINE}, so stop asking for them: ${[...new Set(files)].join(", ")}.`
      : "",
  };
}

export function coachApplyFor(
  f: Applicable,
  projectExists?: (ws: string) => boolean,
  personaOf?: PersonaOf,
  allow: readonly string[] = [],
  edit?: string,
): CoachApply | undefined {
  const { persona, workspace } = f;
  const kind = f.kind as FindingKind;
  if (
    typeof persona !== "string" ||
    typeof workspace !== "string" ||
    !APPLY_NAME_RE.test(persona) ||
    !APPLY_NAME_RE.test(workspace)
  )
    return undefined;
  const who = {
    id: persona,
    ...(!projectExists || projectExists(workspace)
      ? { project: workspace }
      : {}),
  };
  const now = personaOf?.(persona, workspace);
  if (kind === "subagent_opus" && now?.subagentModel === "sonnet")
    return undefined;
  const copy = now?.shipped ? { copy: true } : {};
  const reversible = `Set it back in ${persona}'s persona.`;
  if (kind === "subagent_opus")
    return {
      action: "persona_update",
      args: { ...who, subagentModel: "sonnet", ...copy },
      change: `Set ${persona}'s subagent model to Sonnet.`,
      reversible,
      ...copy,
    };
  if (!now) return undefined;
  const denied =
    kind === "denials" && f.refused?.length
      ? deniedChange(f.refused, allow, now)
      : undefined;
  const text = denied ? denied.text : INSTRUCTIONS[kind];
  const rules = denied?.rules ?? [];
  const marker = `<!-- coach:${kind} -->`;
  const fresh =
    text && (denied || !now.instructions.includes(marker)) ? text : "";
  const files = denied?.files ?? "";
  const add =
    edit !== undefined && (fresh || files)
      ? withoutAllowed(edit, rules)
          .split("\n")
          .filter((l) => !l.startsWith(FILES_LINE))
          .join("\n")
          .trim()
      : fresh;
  const said = [add, files].filter(Boolean).join("\n");
  if (!said && !rules.length) return undefined;
  return {
    action: "persona_update",
    args: {
      ...who,
      ...(said
        ? {
            instructions: `${now.instructions.trimEnd()}\n\n${marker}\n${said}`,
          }
        : {}),
      ...(rules.length
        ? {
            allowedCommands: [...new Set([...now.allowedCommands, ...rules])],
          }
        : {}),
      ...copy,
    },
    change: `Add the Coach's change to ${persona}'s persona.`,
    reversible,
    ...(add ? { add } : {}),
    ...(files ? { files: true as const } : {}),
    ...copy,
  };
}

export function coachRelies(f: Applicable, personaOf?: PersonaOf): string[] {
  const now =
    typeof f.persona === "string" && typeof f.workspace === "string"
      ? personaOf?.(f.persona, f.workspace)
      : undefined;
  if (!now) return [];
  return coachTexts(f).filter((x) => now.instructions.includes(x));
}

export function coachTexts(f: Applicable): string[] {
  if (f.kind !== "denials") return [`<!-- coach:${f.kind} -->`];
  return (f.refused ?? []).flatMap((r) => [
    OWN_WAY[r.label] ?? named(r.label),
    ...(r.paths ?? []).flatMap((x) =>
      typeof x !== "string" && x.hidden ? [named(homeShort(x.path))] : [],
    ),
  ]);
}

const COVERABLE = [
  "subagent_opus",
  "ask_r12",
  "polling",
  "denials",
  "ask_wait",
  "msg_repeat",
  "repeat_ask",
  "trivial_ask",
  "relay",
];

export function coachCovered(
  f: Applicable,
  projectExists?: (ws: string) => boolean,
  personaOf?: PersonaOf,
): boolean {
  if (!COVERABLE.includes(f.kind)) return false;
  if (f.kind === "denials") {
    const fresh = { instructions: "", allowedCommands: [], shipped: false };
    if (
      !f.refused?.length ||
      !Object.values(deniedChange(f.refused, [], fresh)).some(
        (x) => typeof x === "string" && x,
      )
    )
      return false;
  }
  if (typeof f.persona !== "string" || typeof f.workspace !== "string")
    return false;
  if (!personaOf?.(f.persona, f.workspace)) return false;
  return !coachApplyFor(f, projectExists, personaOf);
}

function topRefused(a: CoachAgentRow): RefusedAction[] {
  const by = new Map<string, RefusedAction>();
  for (const r of a.asks?.stats?.refused ?? []) {
    const was = by.get(r.label);
    const one = was ?? {
      label: r.label,
      ...(r.rule ? { rule: r.rule } : {}),
      n: 0,
    };
    one.n++;
    if (r.path && (one.paths?.length ?? 0) < MAX_SAMPLES)
      one.paths = [...new Set([...(one.paths ?? []), r.path])] as string[];
    by.set(r.label, one);
  }
  return [...by.values()].sort((x, y) => y.n - x.n).slice(0, MAX_SAMPLES);
}

function applyOf(kind: FindingKind, a: CoachAgentRow): CoachApply | undefined {
  return kind === "subagent_opus"
    ? coachApplyFor({ kind, persona: a.persona, workspace: a.workspace })
    : undefined;
}

const MB = 1024 * 1024;
const MAX_SAMPLES = 3;
const sample = (at: number, text: string, problems: string[] = []) => ({
  at: new Date(at).toISOString(),
  text,
  problems,
});

function findingsOf(
  a: CoachAgentRow,
  t: FindingThresholds,
  window: CoachWindow,
): CoachFinding[] {
  const who = `${a.agent} (${a.workspace})`;
  const out: CoachFinding[] = [];
  const add = (
    kind: FindingKind,
    title: string,
    evidence: Record<string, number>,
    proposal: string,
    samples?: FindingSample[],
  ) => {
    const apply = applyOf(kind, a);
    const refused = kind === "denials" ? topRefused(a) : [];
    out.push({
      id: `${kind}:${a.agent}`,
      kind,
      agent: a.agent,
      workspace: a.workspace,
      title,
      evidence,
      proposal,
      window,
      ...(samples ? { samples: samples.slice(0, MAX_SAMPLES) } : {}),
      ...(a.persona ? { persona: a.persona } : {}),
      ...(refused.length ? { refused } : {}),
      ...(apply ? { apply } : {}),
    });
  };
  asksFindings(a, t, who, add);
  if (!a.metrics) return out;
  const subCalls = Object.values(a.models?.subagent ?? {}).reduce(
    (n, c) => n + c,
    0,
  );
  const opus = a.metrics.subagent_opus_pct;
  if (subCalls >= t.min_subagent_calls && opus >= t.subagent_opus_pct)
    add(
      "subagent_opus",
      `${who} ran ${opus}% of its subagent calls on Opus.`,
      { subagent_opus_pct: opus, subagent_calls: subCalls },
      "Set its persona's subagent_model to Sonnet, so exploring and checking run on the cheaper model.",
    );
  const forks = a.metrics.fork_opus_calls ?? 0;
  if (forks >= t.min_subagent_calls && forks > (subCalls * opus) / 100)
    add(
      "subagent_fork",
      `${who} made ${forks} calls on Opus in fork subagents.`,
      { fork_calls: forks, subagent_calls: subCalls },
      "Tell its persona to use a general-purpose subagent, not a fork, for searches and checks.",
    );
  const polls = a.perDay?.polls_per_day ?? 0;
  if (polls > 0 && polls >= t.polls_per_day)
    add(
      "polling",
      `${who} polls ${times(polls)} a day.`,
      { polls_per_day: polls },
      "Point it to running long work in the background and waiting to be told, instead of polling.",
      a.asks?.stats?.polls?.map((p) => sample(p.at, p.text)),
    );
  if (
    a.current &&
    a.current.after > 0 &&
    a.current.compactions > a.current.after
  )
    add(
      "no_rotation",
      `${who} is at ${a.current.compactions} compactions, past its limit of ${a.current.after}, and hasn't rotated.`,
      { compactions: a.current.compactions, after: a.current.after },
      "Relaunch it from its handoff.",
    );
  const denials = a.perDay?.denials_per_day ?? 0;
  if (denials > 0 && denials >= t.denials_per_day)
    add(
      "denials",
      `${who} is refused ${times(denials)} a day.`,
      { denials_per_day: denials },
      "Check what it keeps asking for: an allow rule for the person to approve, or a change to how it works.",
    );
  const bytes = a.transcriptBytes ?? 0;
  if (t.transcript_mb > 0 && bytes >= t.transcript_mb * MB)
    add(
      "transcript_size",
      `${who}'s transcripts in the window take ${Math.round(bytes / MB)} MB.`,
      { transcript_mb: Math.round(bytes / MB) },
      "Rotate it, or have it save screenshots to files instead of keeping them in its conversation.",
    );
  return out;
}

type Add = (
  kind: FindingKind,
  title: string,
  evidence: Record<string, number>,
  proposal: string,
  samples?: FindingSample[],
) => void;

function asksFindings(
  a: CoachAgentRow,
  t: FindingThresholds,
  who: string,
  add: Add,
): void {
  if (!a.asks) return;
  const m = a.asks.metrics;
  const stats = a.asks.stats ?? { asks: [], sends: [], received: [] };
  if (m.asks >= t.min_asks && m.ask_r12_pass_pct < t.ask_r12_pass_pct)
    add(
      "ask_r12",
      `${who}: ${m.ask_r12_pass_pct}% of its ${m.asks} asks to a person are plain (the plain-writing rule).`,
      { asks: m.asks, ask_r12_pass_pct: m.ask_r12_pass_pct },
      "Tighten its persona's ask rules: short sentences, every ID explained, each decision a numbered yes/no question.",
      stats.asks
        .filter((x) => x.problems.length)
        .map((x) => sample(x.at, x.text, x.problems)),
    );
  const answered = m.asks - m.asks_unanswered;
  if (answered >= t.min_asks && m.ask_wait_min >= t.ask_wait_min)
    add(
      "ask_wait",
      `${who}'s asks wait ${m.ask_wait_min} minutes for an answer, at the median.`,
      { asks: m.asks, ask_wait_min: m.ask_wait_min },
      "Check whether another agent owns these answers, so the person isn't asked; or batch the asks.",
      stats.asks
        .filter((x) => x.answeredAt !== undefined)
        .sort((x, y) => y.answeredAt! - y.at - (x.answeredAt! - x.at))
        .map((x) => sample(x.at, x.text)),
    );
  if (t.sends_repeated > 0 && m.sends_repeated >= t.sends_repeated) {
    const count = new Map<string, number>();
    for (const s of stats.sends)
      count.set(sendKey(s), (count.get(sendKey(s)) ?? 0) + 1);
    const top = [...stats.sends]
      .filter(
        (s, i, all) => all.findIndex((x) => sendKey(x) === sendKey(s)) === i,
      )
      .filter((s) => (count.get(sendKey(s)) ?? 0) > 1)
      .sort(
        (x, y) => (count.get(sendKey(y)) ?? 0) - (count.get(sendKey(x)) ?? 0),
      );
    add(
      "msg_repeat",
      `${who} sent other agents the same text again ${m.sends_repeated} times.`,
      { sends: m.sends, sends_repeated: m.sends_repeated },
      "Find out why it resends: a missed reply, or a loop. Say it once, and wait to be told.",
      top.map((s) => sample(s.at, `to ${s.to}: ${s.text}`)),
    );
  }
  const noReplyPct = m.sends
    ? Math.round((m.sends_no_reply / m.sends) * 100)
    : 0;
  if (m.sends >= t.min_sends && noReplyPct >= t.sends_no_reply_pct)
    add(
      "msg_no_reply",
      `${who}: ${noReplyPct}% of its ${m.sends} messages to other agents got no reply.`,
      { sends: m.sends, sends_no_reply: m.sends_no_reply },
      "Check it sends to the agent that owns the answer, and that the other agent reads its messages.",
      stats.sends
        .filter((s) => !replied(s, stats.received))
        .map((s) => sample(s.at, `to ${s.to}: ${s.text}`)),
    );
}

export function coachFindings(
  report: CoachReport,
  t: FindingThresholds,
): CoachFinding[] {
  return report.agents.flatMap((a) => findingsOf(a, t, report.window));
}

export interface Dismissal {
  id: string;
  reason: string;
  by: string;
  at: string;
}

const ID_RE = /^[a-z_]{1,32}:[A-Za-z0-9._-]{1,128}$/;
const MAX_REASON = 500;

function dismissedFile(stateDir: string): string {
  return path.join(stateDir, "coach", "dismissed.json");
}

export function readDismissals(stateDir: string): Dismissal[] {
  try {
    const v = JSON.parse(fs.readFileSync(dismissedFile(stateDir), "utf-8"));
    return Array.isArray(v)
      ? v.filter(
          (d): d is Dismissal =>
            !!d &&
            typeof d.id === "string" &&
            ID_RE.test(d.id) &&
            typeof d.reason === "string" &&
            typeof d.by === "string" &&
            typeof d.at === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export type DismissResult =
  | { ok: true }
  | {
      ok: false;
      code: "bad_id" | "reason_too_long" | "apply_waiting";
      error: string;
    };

export function dismissFinding(
  stateDir: string,
  id: string,
  reason: string,
  by: string,
  at: string = new Date().toISOString(),
): DismissResult {
  if (typeof id !== "string" || !ID_RE.test(id))
    return { ok: false, code: "bad_id", error: "That isn't a finding's id." };
  const why = typeof reason === "string" ? reason.trim() : "";
  if (why.length > MAX_REASON)
    return {
      ok: false,
      code: "reason_too_long",
      error: `Keep the reason to ${MAX_REASON} characters.`,
    };
  const list = readDismissals(stateDir).filter((d) => d.id !== id);
  list.push({ id, reason: why, by, at });
  writePrivate(dismissedFile(stateDir), JSON.stringify(list, null, 2) + "\n");
  return { ok: true };
}

export type UndismissResult =
  | { ok: true }
  | { ok: false; code: "bad_id" | "not_dismissed"; error: string };

export function undismissFinding(
  stateDir: string,
  id: string,
): UndismissResult {
  if (typeof id !== "string" || !ID_RE.test(id))
    return { ok: false, code: "bad_id", error: "That isn't a finding's id." };
  const all = readDismissals(stateDir);
  const list = all.filter((d) => d.id !== id);
  if (list.length === all.length)
    return {
      ok: false,
      code: "not_dismissed",
      error: "That finding isn't dismissed.",
    };
  writePrivate(dismissedFile(stateDir), JSON.stringify(list, null, 2) + "\n");
  return { ok: true };
}

export function openFindings(
  stateDir: string,
  findings: readonly CoachFinding[],
): CoachFinding[] {
  const gone = new Set(readDismissals(stateDir).map((d) => d.id));
  return findings
    .filter((f) => !gone.has(f.id))
    .map((f) =>
      f.refused ? { ...f, refused: flagHidden(f.refused, stateDir) } : f,
    );
}
