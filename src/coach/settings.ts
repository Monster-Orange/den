export interface FindingThresholds {
  subagent_opus_pct: number;
  min_subagent_calls: number;
  polls_per_day: number;
  denials_per_day: number;
  transcript_mb: number;
  ask_r12_pass_pct: number;
  min_asks: number;
  ask_wait_min: number;
  sends_repeated: number;
  sends_no_reply_pct: number;
  min_sends: number;
  sentence_words: number;
}

export const FINDING_DEFAULTS: Readonly<FindingThresholds> = Object.freeze({
  subagent_opus_pct: 50,
  min_subagent_calls: 20,
  polls_per_day: 20,
  denials_per_day: 5,
  transcript_mb: 1024,
  ask_r12_pass_pct: 80,
  min_asks: 3,
  ask_wait_min: 240,
  sends_repeated: 3,
  sends_no_reply_pct: 50,
  min_sends: 5,
  sentence_words: 25,
});

export interface JudgeSettings {
  enabled: boolean;
  model: string;
  budget_tokens: number;
  budget_tokens_day: number;
  max_items: number;
}

export const JUDGE_DEFAULTS: Readonly<JudgeSettings> = Object.freeze({
  enabled: false,
  model: "haiku",
  budget_tokens: 200_000,
  budget_tokens_day: 1_000_000,
  max_items: 40,
});

export const JUDGE_SENDS_NOTE =
  "On, the Coach sends short samples of agents' asks, messages and the person's prompts, with secrets taken out, to the model provider, to judge them. Each call also carries the runtime CLI's own context, which includes the email the CLI is signed in with.";

export interface CoachSettings {
  enabled: boolean;
  window_days: number;
  keep_runs: number;
  stuck_minutes: number;
  release_repos: string[];
  release_lead: string;
  findings: FindingThresholds;
  judge: JudgeSettings;
  run_at: string;
  triage?: boolean;
  idle_minutes?: number;
}

export const COACH_ROW = "agents.coach";
export const COACH_SETTINGS_LINK = `/settings#${COACH_ROW}`;

export const COACH_DEFAULTS: Readonly<CoachSettings> = Object.freeze({
  enabled: true,
  window_days: 7,
  keep_runs: 100,
  stuck_minutes: 30,
  release_repos: [],
  release_lead: "",
  findings: FINDING_DEFAULTS,
  judge: JUDGE_DEFAULTS,
  run_at: "06:00",
});

const JUDGE_KEYS = Object.keys(JUDGE_DEFAULTS) as (keyof JudgeSettings)[];

function checkJudge(raw: unknown): JudgeSettings {
  const out = { ...JUDGE_DEFAULTS };
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== "object" || Array.isArray(raw))
    throw new Error(
      `agents.coach.judge: a map of settings (${JUDGE_KEYS.join(", ")}) (got ${JSON.stringify(raw)})`,
    );
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(r))
    if (!(JUDGE_KEYS as string[]).includes(k))
      throw new Error(
        `agents.coach.judge.${k}: not a judge setting (${JUDGE_KEYS.join(", ")})`,
      );
  if (r.enabled !== undefined) {
    if (typeof r.enabled !== "boolean")
      throw new Error(
        `agents.coach.judge.enabled: true or false (got ${JSON.stringify(r.enabled)})`,
      );
    out.enabled = r.enabled;
  }
  if (r.model !== undefined) {
    if (
      typeof r.model !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(r.model)
    )
      throw new Error(
        `agents.coach.judge.model: a model name, letters, digits and . _ : - (got ${JSON.stringify(r.model)})`,
      );
    out.model = r.model;
  }
  if (r.budget_tokens !== undefined)
    out.budget_tokens = wholeIn("judge.budget_tokens", r.budget_tokens, 0, 1e9);
  if (r.budget_tokens_day !== undefined)
    out.budget_tokens_day = wholeIn(
      "judge.budget_tokens_day",
      r.budget_tokens_day,
      0,
      1e10,
    );
  if (r.max_items !== undefined)
    out.max_items = wholeIn("judge.max_items", r.max_items, 0, 10_000);
  return out;
}

const KEYS = new Set([...Object.keys(COACH_DEFAULTS), "triage", "idle_minutes"]);
const FINDING_KEYS = Object.keys(
  FINDING_DEFAULTS,
) as (keyof FindingThresholds)[];

function checkFindings(raw: unknown): FindingThresholds {
  const out = { ...FINDING_DEFAULTS };
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== "object" || Array.isArray(raw))
    throw new Error(
      `agents.coach.findings: a map of thresholds (${FINDING_KEYS.join(", ")}) (got ${JSON.stringify(raw)})`,
    );
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(FINDING_KEYS as string[]).includes(k))
      throw new Error(
        `agents.coach.findings.${k}: not a threshold (${FINDING_KEYS.join(", ")})`,
      );
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0)
      throw new Error(
        `agents.coach.findings.${k}: a number, 0 or more (got ${JSON.stringify(v)})`,
      );
    out[k as keyof FindingThresholds] = v;
  }
  return out;
}

function wholeIn(key: string, v: unknown, lo: number, hi: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < lo || v > hi)
    throw new Error(
      `agents.coach.${key}: a whole number from ${lo} to ${hi} (got ${JSON.stringify(v)})`,
    );
  return v;
}

const RUN_AT = /^([01]\d|2[0-3]):[0-5]\d$/;

function runAt(v: unknown): string {
  if (typeof v === "string" && RUN_AT.test(v)) return v;
  throw new Error(
    `agents.coach.run_at: a local time as HH:MM, 00:00 to 23:59 (got ${JSON.stringify(v)})`,
  );
}

const REPO = /^[\w.-]+\/[\w.-]+$/;

function repoList(v: unknown): string[] {
  if (Array.isArray(v) && v.every((x) => typeof x === "string" && REPO.test(x)))
    return v as string[];
  throw new Error(
    `agents.coach.release_repos: a list of owner/repo (got ${JSON.stringify(v)})`,
  );
}

function agentId(v: unknown): string {
  if (typeof v === "string" && /^[\w.-]*$/.test(v)) return v;
  throw new Error(
    `agents.coach.release_lead: an agent's id (got ${JSON.stringify(v)})`,
  );
}

export function checkCoachConfig(raw: unknown): CoachSettings {
  if (raw === undefined || raw === null)
    return {
      ...COACH_DEFAULTS,
      findings: { ...FINDING_DEFAULTS },
      judge: { ...JUDGE_DEFAULTS },
    };
  if (typeof raw !== "object" || Array.isArray(raw))
    throw new Error(
      `agents.coach: a map of settings (enabled, window_days, keep_runs, stuck_minutes, release_repos, release_lead, run_at, triage, idle_minutes, findings, judge) (got ${JSON.stringify(raw)})`,
    );
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(r))
    if (!KEYS.has(k))
      throw new Error(
        `agents.coach.${k}: not a Coach setting (enabled, window_days, keep_runs, stuck_minutes, release_repos, release_lead, run_at, triage, idle_minutes, findings, judge)`,
      );
  const out = {
    ...COACH_DEFAULTS,
    findings: checkFindings(r.findings),
    judge: checkJudge(r.judge),
  };
  if (r.enabled !== undefined) {
    if (typeof r.enabled !== "boolean")
      throw new Error(
        `agents.coach.enabled: true or false (got ${JSON.stringify(r.enabled)})`,
      );
    out.enabled = r.enabled;
  }
  if (r.window_days !== undefined)
    out.window_days = wholeIn("window_days", r.window_days, 1, 90);
  if (r.keep_runs !== undefined)
    out.keep_runs = wholeIn("keep_runs", r.keep_runs, 1, 10_000);
  if (r.stuck_minutes !== undefined)
    out.stuck_minutes = wholeIn("stuck_minutes", r.stuck_minutes, 1, 10_080);
  if (r.release_repos !== undefined && r.release_repos !== null)
    out.release_repos = repoList(r.release_repos);
  if (r.release_lead !== undefined && r.release_lead !== null)
    out.release_lead = agentId(r.release_lead);
  if (r.run_at !== undefined) out.run_at = runAt(r.run_at);
  if (r.triage !== undefined) out.triage = flag("triage", r.triage);
  if (r.idle_minutes !== undefined && r.idle_minutes !== null)
    out.idle_minutes = idleMinutes(r.idle_minutes);
  return out;
}

const idleMinutes = (v: unknown) => wholeIn("idle_minutes", v, 1, 240);

function flag(name: string, v: unknown): boolean {
  if (typeof v !== "boolean")
    throw new Error(
      `agents.coach.${name}: true or false (got ${JSON.stringify(v)})`,
    );
  return v;
}

export function userCoach(
  den: CoachSettings | undefined,
  mine: unknown,
  judgeOn: boolean,
): CoachSettings {
  const base = den ?? checkCoachConfig(undefined);
  const own = (mine ?? {}) as Record<string, unknown>;
  const on = own.enabled;
  if (on !== undefined && on !== null && typeof on !== "boolean")
    throw new Error(
      `agents.coach.enabled must be true or false (got ${JSON.stringify(on)})`,
    );
  return {
    ...base,
    ...(typeof on === "boolean" ? { enabled: on } : {}),
    ...(own.release_repos
      ? { release_repos: repoList(own.release_repos) }
      : {}),
    ...(own.release_lead ? { release_lead: agentId(own.release_lead) } : {}),
    ...(own.run_at !== undefined && own.run_at !== null
      ? { run_at: runAt(own.run_at) }
      : {}),
    ...(own.triage !== undefined && own.triage !== null
      ? { triage: flag("triage", own.triage) }
      : {}),
    ...(own.idle_minutes !== undefined && own.idle_minutes !== null
      ? { idle_minutes: idleMinutes(own.idle_minutes) }
      : {}),
    judge: { ...base.judge, enabled: judgeOn },
  };
}

function patchCoachRelease(key: "release_repos" | "release_lead") {
  return (
    user: Record<string, unknown>,
    v: unknown,
  ): { ok: true } | { ok: false; error: string } => {
    const agents = { ...((user.agents as object | undefined) ?? {}) } as Record<
      string,
      unknown
    >;
    const coach = {
      ...((agents.coach as object | undefined) ?? {}),
    } as Record<string, unknown>;
    if (v === null) delete coach[key];
    else
      try {
        coach[key] = key === "release_repos" ? repoList(v) : agentId(v);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    if (Object.keys(coach).length) agents.coach = coach;
    else delete agents.coach;
    if (Object.keys(agents).length) user.agents = agents;
    else delete user.agents;
    return { ok: true };
  };
}

export const patchCoachFlag = (name: "enabled" | "triage") =>
  function (
    user: Record<string, unknown>,
    on: unknown,
  ): { ok: true } | { ok: false; error: string } {
    if (on !== null && typeof on !== "boolean")
      return { ok: false, error: `coach.${name} is true, false or null` };
    const agents = { ...((user.agents as object | undefined) ?? {}) } as Record<
      string,
      unknown
    >;
    const coach = { ...((agents.coach as object | undefined) ?? {}) } as Record<
      string,
      unknown
    >;
    if (on === null) delete coach[name];
    else coach[name] = on;
    if (Object.keys(coach).length) agents.coach = coach;
    else delete agents.coach;
    if (Object.keys(agents).length) user.agents = agents;
    else delete user.agents;
    return { ok: true };
  };

export const patchCoachEnabled = patchCoachFlag("enabled");

function patchCoachValue(
  key: "run_at" | "idle_minutes",
  check: (v: unknown) => unknown,
) {
  return (
    user: Record<string, unknown>,
    v: unknown,
  ): { ok: true } | { ok: false; error: string } => {
    if (v !== null)
      try {
        check(v);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    const agents = { ...((user.agents as object | undefined) ?? {}) } as Record<
      string,
      unknown
    >;
    const coach = {
      ...((agents.coach as object | undefined) ?? {}),
    } as Record<string, unknown>;
    if (v === null) delete coach[key];
    else coach[key] = v;
    if (Object.keys(coach).length) agents.coach = coach;
    else delete agents.coach;
    if (Object.keys(agents).length) user.agents = agents;
    else delete user.agents;
    return { ok: true };
  };
}

export const patchCoachRunAt = patchCoachValue("run_at", runAt);
export const patchCoachIdleMinutes = patchCoachValue(
  "idle_minutes",
  idleMinutes,
);

export const COACH_VALUE_KEYS = [
  "agents.coach.enabled",
  "agents.coach.run_at",
  "agents.coach.idle_minutes",
  "agents.coach.triage",
] as const;

export const COACH_RELEASE_KEYS = [
  "agents.coach.release_repos",
  "agents.coach.release_lead",
] as const;

export const COACH_FIELDS = [
  { key: "agents.coach.enabled", patch: patchCoachEnabled },
  { key: "agents.coach.run_at", patch: patchCoachRunAt },
  { key: "agents.coach.idle_minutes", patch: patchCoachIdleMinutes },
  { key: "agents.coach.triage", patch: patchCoachFlag("triage") },
  ...(["release_repos", "release_lead"] as const).map((k) => ({
    key: `agents.coach.${k}`,
    patch: patchCoachRelease(k),
  })),
];
