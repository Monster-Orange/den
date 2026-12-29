import * as fs from "node:fs";
import * as path from "node:path";
import {
  readPolicySetting,
  type CriticalArea,
  type PolicyKind,
  type PolicySetting,
  type SettingCategory,
} from "./approval-policy.js";

export const DONT_ASK = "dont_ask";
export const DONT_ASK_WRITES: PolicyKind = "notify";
const MARKS_FILE = "approval-popup-choices.json";

export interface PolicyAsk {
  args?: Record<string, unknown>;
  areas?: CriticalArea[];
  category?: SettingCategory;
}

export function isKindRow(action: string, from: string): boolean {
  return (
    from === `approvals.writes.${action}` ||
    from === `project approvals.writes.${action}`
  );
}

export interface DontAsk {
  offered(
    action: string,
    project: string | undefined,
    widens: boolean,
    ask: PolicyAsk,
  ): boolean;
  stop(a: {
    action: string;
    id: string;
    agent?: string;
    summary: string;
  }): { kind: string; ok: boolean; error?: string };
  marks(): Record<string, string>;
  forget(kinds: readonly string[]): void;
}

export function dontAskDeps(o: {
  stateDir: () => string;
  policy: (
    action: string,
    project: string | undefined,
    widens: boolean,
    ask: PolicyAsk,
    install: PolicySetting,
  ) => { kind: PolicyKind; from: string };
  read: () => unknown;
  write: (next: PolicySetting) => void;
  note: (a: {
    action: string;
    id: string;
    agent?: string;
    summary: string;
  }) => void;
}): DontAsk {
  const file = () => path.join(o.stateDir(), MARKS_FILE);
  const marks = (): Record<string, string> => {
    try {
      return JSON.parse(fs.readFileSync(file(), "utf8")) as Record<
        string,
        string
      >;
    } catch {
      return {};
    }
  };
  const save = (m: Record<string, string>) =>
    fs.writeFileSync(file(), JSON.stringify(m), { mode: 0o600 });
  const withRow = (action: string): PolicySetting => {
    const cur = readPolicySetting(o.read()) ?? {};
    return { ...cur, writes: { ...cur.writes, [action]: DONT_ASK_WRITES } };
  };
  return {
    offered(action, project, widens, ask) {
      try {
        const p = o.policy(action, project, widens, ask, withRow(action));
        return p.kind === DONT_ASK_WRITES && p.from === `approvals.writes.${action}`;
      } catch {
        return false;
      }
    },
    stop(a) {
      try {
        o.write(withRow(a.action));
      } catch (e) {
        return { kind: a.action, ok: false, error: (e as Error).message };
      }
      try {
        save({ ...marks(), [a.action]: new Date().toISOString() });
        o.note(a);
      } catch {
        /* empty */
      }
      return { kind: a.action, ok: true };
    },
    marks,
    forget(kinds) {
      const m = marks();
      if (!kinds.some((k) => k in m)) return;
      for (const k of kinds) delete m[k];
      save(m);
    },
  };
}
