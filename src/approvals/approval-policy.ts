import type { InstallMode } from "../shared/den-config.js";

export type PolicyKind = "auto" | "notify" | "ask";
export const POLICY_KINDS: readonly PolicyKind[] = ["auto", "notify", "ask"];

export const DEFAULT_POLICY: PolicyKind = "notify";

export type HeldWriteRisk = "critical" | "widens" | "routine";

export type CriticalArea = "secrets" | "deletes" | "money";
export const CRITICAL_AREAS: Readonly<
  Record<CriticalArea, { name: RegExp; why: string }>
> = {
  secrets: {
    name: /(^|_)(secret|secrets|token|tokens|credential|credentials|password|passwords)($|_)/,
    why: "reads or changes a secret",
  },
  deletes: {
    name: /(^|_)(delete|remove|drop|purge|wipe|destroy|erase)($|_)/,
    why: "deletes data",
  },
  money: {
    name: /(^|_)(pay|payment|charge|purchase|billing|invoice|refund|spend|money)($|_)/,
    why: "spends money",
  },
};

export function areasOf(action: string): CriticalArea[] {
  return (Object.keys(CRITICAL_AREAS) as CriticalArea[]).filter((a) =>
    CRITICAL_AREAS[a].name.test(action),
  );
}

export const HELD_WRITE_RISK: Readonly<
  Record<
    string,
    {
      risk: HeldWriteRisk;
      why: string;
      areas?: CriticalArea[];
      notAreas?: CriticalArea[];
      kind?: PolicyKind;
      personal?: "keep";
    }
  >
> = {
  project_mode: {
    personal: "keep",
    risk: "widens",
    why: "a looser mode lets agents act without asking; a stricter one only narrows",
  },
  project_agent_cap: {
    personal: "keep",
    risk: "widens",
    why: "a higher cap lets more of a project's agents run at once; a lower one only narrows",
  },
  agent_mode: {
    personal: "keep",
    risk: "widens",
    why: "following a looser project mode widens the agent; a stricter one narrows",
  },
  setting_change: {
    personal: "keep",
    risk: "widens",
    kind: "ask",
    why: "a setting that widens what agents can do needs the person's own Allow (issue 1371); every other one asks until the person chooses per category",
  },
  gate_settings_set: {
    risk: "widens",
    why: "the gate's settings are scheduling on the person's own machine: routine limits, so they follow the person's choice for Limits and performance (issue 1395)",
  },
  agent_sandbox_set: {
    personal: "keep",
    risk: "widens",
    why: "an agent out of the sandbox can write Den's own files (issue 1328); back in only narrows",
  },
  agent_read_allow: {
    personal: "keep",
    risk: "widens",
    why: "an agent reads a folder or file outside its project (issue 3379)",
  },
  project_mcp_add: {
    personal: "keep",
    risk: "critical",
    why: "gives a project's agents new tools, and sends a bearer to a new address",
  },
  project_mcp_remove: {
    risk: "critical",
    notAreas: ["deletes"],
    why: "takes tools away from a project's agents at their next start (issue 352: the person's own Allow); it narrows, so routine on a personal install (issue 1403)",
  },
  project_mcp_update: {
    personal: "keep",
    risk: "critical",
    why: "sends a project's agents' calls, and maybe a bearer, to another address",
  },
  project_event_feed_add: {
    risk: "critical",
    why: "has Den open an app's stream for one of a project's agents, a bearer read by its secrets.refs name; routine on a personal install, with Undo (issue 1480)",
  },
  project_event_feed_remove: {
    risk: "critical",
    notAreas: ["deletes"],
    why: "stops an app's events reaching a project's agent; it deletes no events; routine on a personal install, with Undo (issue 1480)",
  },
  persona_create: {
    risk: "critical",
    why: "a persona carries a mode and commands it may run: new tool access; on a personal install with nothing sandboxed, routine (issue 1403)",
  },
  persona_update: {
    risk: "critical",
    why: "a persona carries a mode and commands it may run: new tool access; on a personal install with nothing sandboxed, routine (issue 1403)",
  },
  persona_hub_allow: {
    personal: "keep",
    risk: "critical",
    why: "gives a teammate's Hub persona its own mode and commands: only the person allows that (issue 2344)",
  },
  hub_skill_allow: {
    personal: "keep",
    risk: "critical",
    why: "gives agents a new version of a Hub skill, code included: only the person allows that (issue 2788)",
  },
  persona_copy_all: {
    personal: "keep",
    risk: "critical",
    why: "publishes every persona's instructions to Hub as the person: only the person allows that (issue 2474)",
  },
  hub_connect: {
    personal: "keep",
    risk: "critical",
    why: "points Den at another Hub, or none: where agents publish and read",
  },
  den_update: {
    risk: "critical",
    why: "installs another Den version (a release); on a personal install routine unless server_agent.self_update: ask (issue 1403)",
  },
  den_restart: {
    risk: "critical",
    why: "restarts Den for every project; server_agent.self_update decides for Den's own agent",
  },
  hub_project_create: {
    personal: "keep",
    risk: "routine",
    why: "asks Hub for a new project; an owner decides it in Hub, and the link only files work",
  },
  hub_link: {
    risk: "routine",
    kind: "ask",
    why: "moves where a project's agents file their Hub work: asks unless the person lowers it; routine on a personal install (issue 1403)",
  },
  agent_create: {
    risk: "widens",
    why: "starts an agent in the project's mode or a stricter one; one that would start outside the sandbox is the person's (issue 1328)",
  },
  agent_folder: { risk: "routine", why: "moves an agent within its project" },
  agent_stop: {
    risk: "routine",
    why: "stops agents of the asker's own project; each stays resumable unless removed (issue 2125)",
  },
  agent_restart: {
    risk: "routine",
    why: "restarts agents of the asker's own project on the same conversation, at the end of their turn",
  },
  workspace_create: { risk: "routine", why: "adds an empty project" },
  repo_add: {
    risk: "critical",
    why: "gives the project's agents a repo they couldn't reach: wider access",
  },
  repo_clone: { risk: "routine", why: "clones a repo into a new folder" },
  den_env_hold_on: {
    risk: "critical",
    why: "changes what every agent started before the hold gets at its next start: a person's own Allow (CRITICAL_HELD_ACTIONS)",
  },
  den_env_allow_keep: {
    risk: "critical",
    why: "lets every agent keep the named variables: it widens what agents get (CRITICAL_HELD_ACTIONS)",
  },
  den_pin_commit: {
    risk: "routine",
    why: "commits and pushes the distribution's new Den pin (package.json, package-lock.json), nothing else",
  },
  den_sandbox_on: {
    risk: "routine",
    why: "puts agents from before the agent sandbox into it: it narrows what they may do",
  },
  service_try: { risk: "routine", why: "starts a service locally" },
  db_rollback_rehearse: {
    personal: "keep",
    risk: "critical",
    why: "builds and runs a project's images against a copy of its data",
  },
  image_rollback_keep: {
    personal: "keep",
    risk: "critical",
    why: "tags an image and may remove an older rollback tag",
  },
  verify_run: {
    personal: "keep",
    risk: "critical",
    why: "runs checks against a shared environment (CRITICAL_HELD_ACTIONS)",
  },
  embed_key_create: {
    personal: "keep",
    risk: "critical",
    why: "lets a web app message an agent and read its state; a person's own ask",
  },
  embed_key_revoke: {
    personal: "keep",
    risk: "critical",
    why: "a person's own ask, from Settings › Embedding",
  },
  gate_runner_token_create: {
    personal: "keep",
    risk: "critical",
    areas: ["secrets"],
    why: "makes a token a CI runner uses to take gate slots on this machine",
  },
  gate_box_set: {
    personal: "keep",
    risk: "critical",
    why: "adds or changes a test box whose browsers take agents' gate runs (CRITICAL_HELD_ACTIONS)",
  },
  gate_box_remove: {
    risk: "critical",
    notAreas: ["deletes"],
    why: "removes a test box: a person's own Allow (CRITICAL_HELD_ACTIONS); on a personal install routine, since a box can be added back (issue 1403)",
  },
  state_folder_own: {
    personal: "keep",
    risk: "critical",
    why: "moves this install onto a new, empty state folder and restarts Den: a person's own Allow",
  },
  web_url_set: {
    personal: "keep",
    risk: "critical",
    why: "changes the address every link, sign-in and Hub uses for this Den: a person's own Allow",
  },
  gate_runner_entry_set: {
    risk: "critical",
    why: "lets a repo's CI jobs run on a test box: it widens what runs there",
  },
  host_restart: {
    risk: "critical",
    why: "restarts the terminal host every agent runs in; a turn still going when the wait runs out is cut",
  },
  host_login_agent_install: {
    personal: "keep",
    risk: "critical",
    why: "installs a login item that runs a repo's script on this Mac outside the sandbox, at every login: a person's own Allow (CRITICAL_HELD_ACTIONS)",
  },
  host_login_agent_uninstall: {
    personal: "keep",
    risk: "critical",
    why: "runs a repo's script on this Mac outside the sandbox to remove a login item: a person's own Allow (CRITICAL_HELD_ACTIONS)",
  },
  test_person_setup: {
    personal: "keep",
    risk: "critical",
    why: "gives a test install on this computer its test person, which its live checks sign in as: a person's own Allow (CRITICAL_HELD_ACTIONS)",
  },
  approval_policy: {
    personal: "keep",
    risk: "critical",
    why: "changes the approval policy itself: a person's only",
  },
  agent_import: {
    risk: "widens",
    kind: "ask",
    why: "brings a conversation started outside Den in as an agent: asks unless the person lowers it; one that would start outside the sandbox is the person's (issue 1328)",
  },
  pr_close: {
    personal: "keep",
    risk: "routine",
    kind: "auto",
    why: "closes a stale or superseded PR after a Hub note: runs unless watched",
  },
  report: {
    personal: "keep",
    risk: "widens",
    why: "files a report on GitHub as the person: to a public (or not known) repository it is visible to everyone, so the person's own Allow; to a private one the policy",
  },
};

export function criticalWhy(
  action: string,
  widens: boolean,
  areas: readonly CriticalArea[] = [],
  mode: InstallMode = "strict",
): string | null {
  const placed = Object.hasOwn(HELD_WRITE_RISK, action)
    ? HELD_WRITE_RISK[action]
    : undefined;
  const touches = [
    ...new Set([
      ...areasOf(action).filter((a) => !placed?.notAreas?.includes(a)),
      ...(placed?.areas ?? []),
      ...areas,
    ]),
  ].filter((a) => Object.hasOwn(CRITICAL_AREAS, a));
  if (touches.length) return `critical: ${touches.join(", ")}`;
  if (widens) return "critical";
  if (mode === "personal" && placed && placed.personal !== "keep") return null;
  const r = placed ? placed.risk : "critical";
  return r === "critical" ? "critical" : null;
}

export function isCriticalWrite(
  action: string,
  widens: boolean,
  areas: readonly CriticalArea[] = [],
  mode: InstallMode = "strict",
): boolean {
  return criticalWhy(action, widens, areas, mode) !== null;
}

export type SettingCategory =
  | "limits"
  | "look"
  | "integrations"
  | "network"
  | "agent_powers";
export const SETTING_CATEGORIES: readonly SettingCategory[] = [
  "limits",
  "look",
  "integrations",
  "network",
  "agent_powers",
];
export type SettingChoice = "auto" | "ask" | "never";
export const SETTING_CHOICES: readonly SettingChoice[] = [
  "auto",
  "ask",
  "never",
];

export function settingChoiceDefault(
  category: SettingCategory,
  mode: InstallMode = "strict",
): SettingChoice {
  if (mode !== "personal") return "ask";
  if (category === "limits" || category === "look") return "auto";
  if (category === "integrations") return "auto";
  return "ask";
}

export function settingChoice(
  category: SettingCategory,
  mode: InstallMode = "strict",
  set?: PolicySetting["settings"],
): { choice: SettingChoice; from: string } {
  const mine = set && Object.hasOwn(set, category) ? set[category] : undefined;
  if (mine) return { choice: mine, from: `approvals.settings.${category}` };
  return {
    choice: settingChoiceDefault(category, mode),
    from: `${mode} install's default for ${category}`,
  };
}

export interface PolicySetting {
  settings?: Partial<Record<SettingCategory, SettingChoice>>;
  policy?: PolicyKind;
  writes?: Record<string, PolicyKind>;
  watch?: string[];
  critical?: string[];
}

export const WATCH_KINDS = [
  "project",
  "repo",
  "service",
  "persona",
  "agent",
] as const;
export const WATCH_RE =
  /^(?:(?:project|repo|service|persona|agent):)?[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
export const WRITE_KIND_RE = /^[a-z][a-z0-9_]{0,63}$/;
export const MAX_POLICY_LIST = 500;

function listOf(v: unknown, key: string, re: RegExp, what: string): string[] {
  if (!Array.isArray(v)) throw new Error(`${key}: a list of ${what}`);
  if (v.length > MAX_POLICY_LIST)
    throw new Error(`${key}: at most ${MAX_POLICY_LIST}`);
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== "string" || !re.test(x.trim()))
      throw new Error(`${key}: ${JSON.stringify(x)} is not ${what}`);
    if (!out.includes(x.trim())) out.push(x.trim());
  }
  return out;
}

function kindOf(v: unknown, key: string): PolicyKind {
  if (typeof v === "string" && (POLICY_KINDS as string[]).includes(v))
    return v as PolicyKind;
  throw new Error(
    `${key}: auto, notify or ask, not ${JSON.stringify(v) ?? "nothing"}`,
  );
}

export function readPolicySetting(
  raw: unknown,
  key = "approvals",
): PolicySetting | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw))
    throw new Error(`${key}: a mapping with policy and writes`);
  const r = raw as Record<string, unknown>;
  const extra = Object.keys(r).filter(
    (k) => !["policy", "writes", "watch", "critical", "settings"].includes(k),
  );
  if (extra.length) throw new Error(`${key}: unknown key ${extra.join(", ")}`);
  const out: PolicySetting = {};
  if (r.policy !== undefined && r.policy !== null)
    out.policy = kindOf(r.policy, `${key}.policy`);
  if (r.writes !== undefined && r.writes !== null) {
    if (typeof r.writes !== "object" || Array.isArray(r.writes))
      throw new Error(`${key}.writes: a mapping of held write to kind`);
    out.writes = {};
    for (const [w, v] of Object.entries(r.writes as Record<string, unknown>))
      out.writes[w] = kindOf(v, `${key}.writes.${w}`);
  }
  if (r.watch !== undefined && r.watch !== null)
    out.watch = listOf(
      r.watch,
      `${key}.watch`,
      WATCH_RE,
      "a watched item (project:, repo:, service:, persona:, agent: or a name)",
    );
  if (r.settings !== undefined && r.settings !== null) {
    if (typeof r.settings !== "object" || Array.isArray(r.settings))
      throw new Error(`${key}.settings: a mapping of category to choice`);
    out.settings = {};
    for (const [c, v] of Object.entries(
      r.settings as Record<string, unknown>,
    )) {
      if (!(SETTING_CATEGORIES as string[]).includes(c))
        throw new Error(
          `${key}.settings: ${JSON.stringify(c)} is not a category (${SETTING_CATEGORIES.join(", ")})`,
        );
      const ok: readonly string[] =
        c === "agent_powers" ? ["ask", "never"] : SETTING_CHOICES;
      if (typeof v !== "string" || !ok.includes(v))
        throw new Error(
          `${key}.settings.${c}: ${ok.join(", ")}, not ${JSON.stringify(v) ?? "nothing"}`,
        );
      out.settings[c as SettingCategory] = v as SettingChoice;
    }
  }
  if (r.critical !== undefined && r.critical !== null)
    out.critical = listOf(
      r.critical,
      `${key}.critical`,
      WRITE_KIND_RE,
      "a kind of write (repo_clone, service_try, …)",
    );
  return out;
}

export function writeTargets(
  action: string,
  args: Record<string, unknown>,
  project: string | undefined,
): string[] {
  const s = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim() : undefined;
  const out = new Set<string>();
  const add = (kind: string, v: string | undefined) => {
    if (v) out.add(`${kind}:${v}`);
  };
  add("project", project);
  add("project", s(args.project));
  add("project", s(args.workspace));
  if (action === "workspace_create") add("project", s(args.name));
  const service = s(args.service);
  if (service) {
    add("service", service);
    add("repo", service.split("/")[0]);
  }
  const base = (p: string | undefined) =>
    p
      ?.replace(/[/\\]+$/, "")
      .split(/[/\\:]/)
      .pop()
      ?.replace(/\.git$/, "");
  add("repo", base(s(args.path)));
  add("repo", base(s(args.source)));
  const repo = s(args.repo);
  add("repo", repo);
  if (repo?.includes("/")) add("repo", base(repo));
  if (action.startsWith("persona_")) add("persona", s(args.id));
  add("persona", s(args.persona));
  add("agent", s(args.agent));
  return [...out];
}

export function watchedTarget(
  targets: readonly string[],
  watch: readonly string[],
): string | undefined {
  for (const t of targets) {
    const name = t.slice(t.indexOf(":") + 1);
    if (watch.some((w) => w === t || (!w.includes(":") && w === name)))
      return t;
  }
  return undefined;
}

export function pinsAsWatched(pins: readonly string[]): string[] {
  return pins.map((p) => (p.includes("/") ? `service:${p}` : `repo:${p}`));
}

const STRICT: Record<PolicyKind, number> = { auto: 0, notify: 1, ask: 2 };
const stricter = (a: PolicyKind, b: PolicyKind): PolicyKind =>
  STRICT[a] >= STRICT[b] ? a : b;

export function policyFor(
  action: string,
  o: {
    widens?: boolean;
    areas?: readonly CriticalArea[];
    install?: PolicySetting;
    project?: PolicySetting;
    targets?: readonly string[];
    pins?: readonly string[];
    mode?: InstallMode;
    setting?: { category: SettingCategory };
  },
): { kind: PolicyKind; from: string } {
  const mode = o.mode ?? "strict";
  const why = criticalWhy(action, o.widens === true, o.areas, mode);
  if (why) return { kind: "ask", from: why };
  if (o.project?.critical?.includes(action))
    return { kind: "ask", from: "project approvals.critical" };
  if (o.install?.critical?.includes(action))
    return { kind: "ask", from: "approvals.critical" };
  const targets = o.targets ?? [];
  const watched = watchedTarget(targets, [
    ...(o.project?.watch ?? []),
    ...(o.install?.watch ?? []),
  ]);
  if (watched) return { kind: "ask", from: `watched ${watched}` };
  const pinned = watchedTarget(targets, o.pins ?? []);
  if (pinned) return { kind: "ask", from: `favorited ${pinned}` };
  if (o.setting) {
    const c = settingChoice(o.setting.category, mode, o.install?.settings);
    return c.choice === "auto"
      ? { kind: "notify", from: c.from }
      : { kind: "ask", from: c.from };
  }
  const own = (s: PolicySetting | undefined) =>
    s?.writes && Object.hasOwn(s.writes, action) ? s.writes[action] : undefined;
  const entry = Object.hasOwn(HELD_WRITE_RISK, action)
    ? HELD_WRITE_RISK[action]
    : undefined;
  const placed =
    mode === "personal" && entry?.personal !== "keep" ? undefined : entry?.kind;
  const withOwn = (k: PolicyKind, from: string) =>
    placed && stricter(placed, k) !== k
      ? { kind: placed, from: `${action}'s own kind` }
      : { kind: k, from };
  const p = own(o.project);
  if (p) return { kind: p, from: `project approvals.writes.${action}` };
  if (o.project?.policy)
    return withOwn(o.project.policy, "project approvals.policy");
  const i = own(o.install);
  if (i) return { kind: i, from: `approvals.writes.${action}` };
  if (o.install?.policy) return withOwn(o.install.policy, "approvals.policy");
  if (placed) return { kind: placed, from: `${action}'s own kind` };
  return { kind: DEFAULT_POLICY, from: "default" };
}

export function writesNow(
  mode: InstallMode,
  install: PolicySetting | undefined,
  project?: PolicySetting,
): Record<string, "ask" | "auto"> {
  return Object.fromEntries(
    Object.keys(HELD_WRITE_RISK).map((action) => {
      const p = policyFor(action, { mode, install, project });
      return [action, p.kind === "ask" ? "ask" : "auto"];
    }),
  );
}

export function patchApprovals(
  current: unknown,
  patch: {
    policy?: unknown;
    watch?: unknown;
    critical?: unknown;
    settings?: unknown;
    writes?: unknown;
  },
  key = "approvals",
):
  | { ok: true; value: PolicySetting | undefined }
  | { ok: false; error: string } {
  try {
    const cur: PolicySetting = { ...(readPolicySetting(current, key) ?? {}) };
    if (patch.policy !== undefined) {
      if (patch.policy === null || patch.policy === "") delete cur.policy;
      else cur.policy = kindOf(patch.policy, `${key}_policy`);
    }
    const list = (v: unknown): unknown =>
      typeof v === "string"
        ? v
            .split(/[,\n]/)
            .map((x) => x.trim())
            .filter(Boolean)
        : v;
    for (const k of ["watch", "critical"] as const) {
      const v = patch[k];
      if (v === undefined) continue;
      const l = v === null ? [] : list(v);
      const checked = readPolicySetting({ [k]: l }, key)?.[k] ?? [];
      if (checked.length) cur[k] = checked;
      else delete cur[k];
    }
    if (patch.writes !== undefined) {
      if (patch.writes === null) delete cur.writes;
      else {
        if (typeof patch.writes !== "object" || Array.isArray(patch.writes))
          throw new Error(`${key}_writes: a mapping of held write to kind`);
        const next: Record<string, PolicyKind> = { ...(cur.writes ?? {}) };
        for (const [w, v] of Object.entries(
          patch.writes as Record<string, unknown>,
        )) {
          if (!WRITE_KIND_RE.test(w))
            throw new Error(`${key}_writes: ${JSON.stringify(w)} is no write`);
          if (v === null || v === "") delete next[w];
          else next[w] = kindOf(v, `${key}.writes.${w}`);
        }
        if (Object.keys(next).length) cur.writes = next;
        else delete cur.writes;
      }
    }
    if (patch.settings !== undefined) {
      if (patch.settings === null) delete cur.settings;
      else {
        if (typeof patch.settings !== "object" || Array.isArray(patch.settings))
          throw new Error(`${key}_settings: a mapping of category to choice`);
        const next: Record<string, unknown> = { ...(cur.settings ?? {}) };
        for (const [c, v] of Object.entries(
          patch.settings as Record<string, unknown>,
        ))
          if (v === null) delete next[c];
          else next[c] = v;
        const checked = readPolicySetting({ settings: next }, key)?.settings;
        if (checked && Object.keys(checked).length) cur.settings = checked;
        else delete cur.settings;
      }
    }
    return {
      ok: true,
      value: Object.keys(cur).length ? cur : undefined,
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function approvalsView(
  raw: unknown,
  mode: InstallMode = "strict",
): {
  policy: PolicyKind | null;
  watch: string[];
  critical: string[];
  writes: Record<string, PolicyKind>;
  settings: Record<SettingCategory, { choice: SettingChoice; set: boolean }>;
} {
  let s: PolicySetting | undefined;
  try {
    s = readPolicySetting(raw);
  } catch {
    s = undefined;
  }
  return {
    policy: s?.policy ?? null,
    watch: s?.watch ?? [],
    critical: s?.critical ?? [],
    writes: s?.writes ?? {},
    settings: Object.fromEntries(
      SETTING_CATEGORIES.map((c) => [
        c,
        {
          choice: settingChoice(c, mode, s?.settings).choice,
          set: !!s?.settings && Object.hasOwn(s.settings, c),
        },
      ]),
    ) as Record<SettingCategory, { choice: SettingChoice; set: boolean }>,
  };
}

export function lockedWrites(mode: InstallMode = "strict"): string[] {
  return Object.keys(HELD_WRITE_RISK).filter(
    (k) => criticalWhy(k, false, [], mode) !== null,
  );
}
