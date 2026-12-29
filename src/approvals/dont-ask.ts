import {
  readPolicySetting,
  type CriticalArea,
  type PolicyKind,
  type PolicySetting,
  type SettingCategory,
} from "./approval-policy.js";

export const DONT_ASK = "dont_ask";
export const DONT_ASK_WRITES: PolicyKind = "auto";

export interface PolicyAsk {
  args?: Record<string, unknown>;
  areas?: CriticalArea[];
  category?: SettingCategory;
}

export interface CardWhy {
  code:
    | "agent"
    | "watched"
    | "pinned"
    | "project"
    | "all"
    | "kind"
    | "critical"
    | "always"
    | "strict"
    | "setting"
    | "self_update";
  item?: string;
  area?: string;
  project?: string;
  category?: SettingCategory;
}

export interface DontAskAt {
  project?: string;
  category?: SettingCategory;
}

export function isKindRow(action: string, from: string): boolean {
  return (
    from === `approvals.writes.${action}` ||
    from === `project approvals.writes.${action}` ||
    from.startsWith("approvals.settings.")
  );
}

interface Stopped {
  action: string;
  id: string;
  dontAskAt?: DontAskAt;
}

export interface DontAsk {
  offered(
    action: string,
    project: string | undefined,
    widens: boolean,
    ask: PolicyAsk,
  ): DontAskAt | null;
  stop(a: Stopped): {
    kind: string;
    ok: boolean;
    project?: string;
    error?: string;
  };
}

export function dontAskDeps(o: {
  policy: (
    action: string,
    project: string | undefined,
    widens: boolean,
    ask: PolicyAsk,
    install: PolicySetting,
    own?: PolicySetting,
  ) => { kind: PolicyKind; from: string };
  read: (project?: string) => unknown;
  write: (next: PolicySetting, project?: string) => void;
  note: (a: Stopped, error?: string) => void;
}): DontAsk {
  const current = (project?: string): PolicySetting =>
    readPolicySetting(o.read(project)) ?? {};
  const chosen = (action: string, at: DontAskAt): PolicySetting => {
    const cur = current(at.project);
    return at.category
      ? { ...cur, settings: { ...cur.settings, [at.category]: "auto" } }
      : { ...cur, writes: { ...cur.writes, [action]: DONT_ASK_WRITES } };
  };
  const scopeOf = (
    action: string,
    project: string | undefined,
    category: SettingCategory | undefined,
  ): DontAskAt => {
    if (category) return { category };
    const own = project ? current(project) : {};
    return own.policy || own.writes?.[action] ? { project } : {};
  };
  const told = (a: Stopped, error?: string) => {
    try {
      o.note(a, error);
    } catch {
      /* empty */
    }
  };
  return {
    offered(action, project, widens, ask) {
      if (action === "gate_settings_set") return null;
      try {
        const at = scopeOf(action, project, ask.category);
        const next = chosen(action, at);
        const p = at.project
          ? o.policy(action, project, widens, ask, current(), next)
          : o.policy(action, project, widens, ask, next);
        if (p.kind === "ask") return null;
        if (at.category) return at;
        const row = `approvals.writes.${action}`;
        return p.from === (at.project ? `project ${row}` : row) ? at : null;
      } catch {
        return null;
      }
    },
    stop(a) {
      const at = a.dontAskAt ?? {};
      const where = at.project ? { project: at.project } : {};
      try {
        o.write(chosen(a.action, at), at.project);
      } catch (e) {
        const error = (e as Error).message;
        told(a, error);
        return { kind: a.action, ok: false, ...where, error };
      }
      told(a);
      return { kind: a.action, ok: true, ...where };
    },
  };
}
