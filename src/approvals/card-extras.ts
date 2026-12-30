import {
  criticalWhy,
  lockedWrites,
  type CriticalArea,
  type PolicyKind,
  type SettingCategory,
} from "./approval-policy.js";
import {
  DONT_ASK,
  isKindRow,
  type DontAsk,
  type DontAskAt,
  type CardWhy,
} from "./dont-ask.js";
import {
  STOP_WATCHING,
  type StopSaid,
  type StopWatch,
  type StopWatchAt,
} from "./stop-watch.js";
import type { ApprovalQueue, Decision } from "./approvals.js";
import type { InstallMode } from "../shared/den-config.js";
import type { NotificationStore } from "../notifications/notifications.js";

function whyFrom(
  from: string,
  project: string | undefined,
  category: SettingCategory | undefined,
): CardWhy {
  const watched = /^watched (.+)$/.exec(from);
  if (watched) return { code: "watched", item: watched[1] };
  const own = from.startsWith("project ") && project ? { project } : {};
  if (from.endsWith("approvals.critical")) return { code: "critical", ...own };
  if (from.includes("approvals.writes.")) return { code: "kind", ...own };
  if (from.endsWith("approvals.policy"))
    return own.project ? { code: "project", ...own } : { code: "all" };
  if (from.startsWith("server_agent.self_update"))
    return { code: "self_update" };
  if (category) return { code: "setting", category };
  if (from.endsWith("'s own kind")) return { code: "strict" };
  return { code: "always" };
}

export function safeInstallMode(read?: () => InstallMode): InstallMode {
  try {
    return read?.() ?? "strict";
  } catch {
    return "strict";
  }
}

export type HeldPolicy = (
  action: string,
  project: string | undefined,
  widens: boolean,
  ask?: {
    args: Record<string, unknown>;
    areas?: CriticalArea[];
    category?: SettingCategory;
  },
) => { kind: PolicyKind; from: string };

interface Asked {
  agent: boolean;
  askAnyway: boolean;
  action: string;
  project: string | undefined;
  mode: InstallMode;
  args: Record<string, unknown>;
  checked: {
    personOnly?: boolean;
    areas?: CriticalArea[];
    category?: SettingCategory;
    choices?: string[];
  };
}

export function judgeAsk(
  deps: {
    dontAsk?: DontAsk;
    stopWatch?: StopWatch;
    policy?: HeldPolicy;
  },
  o: Asked,
): {
  ran: { kind: PolicyKind; from: string } | null;
  heldBy: string | undefined;
  askedBecause?: string;
  choices: string[];
  why: CardWhy | undefined;
  dontAskAt?: DontAskAt;
  stopWatchAt?: StopWatchAt;
} {
  const choices = [...(o.checked.choices ?? [])];
  let ran: { kind: PolicyKind; from: string } | null = null;
  let heldBy: string | undefined;
  if (!o.agent) return { ran, heldBy, choices, why: undefined };
  const widens = o.checked.personOnly === true;
  const critical = criticalWhy(o.action, widens, o.checked.areas, o.mode);
  if (critical) {
    const area =
      /^critical: ([a-z]+)/.exec(critical)?.[1] ??
      (widens ? "widens" : undefined);
    const named = area && !lockedWrites(o.mode).includes(o.action);
    const why: CardWhy = { code: "always", ...(named ? { area } : {}) };
    return { ran, heldBy, askedBecause: critical, choices, why };
  }
  const ask = {
    args: o.args,
    ...(o.checked.areas?.length ? { areas: o.checked.areas } : {}),
    ...(o.checked.category ? { category: o.checked.category } : {}),
  };
  let why: CardWhy | undefined;
  try {
    const p = deps.policy?.(o.action, o.project, widens, ask);
    if (p) {
      if (p.kind !== "ask") {
        if (!o.askAnyway || isKindRow(o.action, p.from)) ran = p;
        else why = { code: "agent" };
      } else {
        why = whyFrom(p.from, o.project, o.checked.category);
        if (!o.askAnyway) heldBy = p.from;
      }
    }
  } catch {
    ran = null;
  }
  const at = ran
    ? null
    : deps.dontAsk?.offered(o.action, o.project, widens, ask);
  if (at) choices.push(DONT_ASK);
  const watch =
    why?.code === "watched"
      ? deps.stopWatch?.offered(o.action, o.project, ask, o.askAnyway)
      : null;
  if (watch) choices.push(STOP_WATCHING);
  return {
    ran,
    heldBy,
    askedBecause: heldBy ?? (o.askAnyway ? "ask" : undefined),
    choices,
    why,
    ...(at ? { dontAskAt: at } : {}),
    ...(watch ? { stopWatchAt: watch } : {}),
  };
}

export const decideAndStop =
  (deps: { queue: ApprovalQueue; dontAsk?: DontAsk; stopWatch?: StopWatch }) =>
  async (
    id: string,
    decision: Decision,
    session: string,
    chosen: Parameters<ApprovalQueue["decide"]>[3],
  ): Promise<
    Awaited<ReturnType<ApprovalQueue["decide"]>> & {
      stopped?: {
        dontAsk?: ReturnType<DontAsk["stop"]>;
        stopWatch?: StopSaid;
      };
    }
  > => {
    const r = await deps.queue.decide(id, decision, session, chosen);
    if (!r.ok || r.repeat || decision !== "allow") return r;
    const dontAsk = chosen?.[DONT_ASK]
      ? deps.dontAsk?.stop(r.approval)
      : undefined;
    const stopWatch = chosen?.[STOP_WATCHING]
      ? (deps.stopWatch?.stop(r.approval) ?? undefined)
      : undefined;
    return dontAsk || stopWatch ? { ...r, stopped: { dontAsk, stopWatch } } : r;
  };

const rowLink = (action: string, at: DontAskAt): string =>
  at.category
    ? `/?settings=agents.settings_${at.category}`
    : at.project
      ? `/?settings=workspace.approvals_writes.${action}&project=${encodeURIComponent(at.project)}`
      : `/?settings=agents.approvals_writes.${action}`;

export function markSelfUpdate(
  now: Record<string, string>,
  asks: (action: string) => boolean,
): Record<string, string> {
  for (const action of ["den_update", "den_restart"])
    if (asks(action)) now[action] = "self_update";
  return now;
}

export function decidedDetail(
  decision: string,
  r: {
    approval: { action: string; summary: string };
    stopped?: {
      dontAsk?: { kind: string; ok: boolean; project?: string };
      stopWatch?: { item: string; ok: boolean };
    };
  },
  id: string,
): string {
  const d = r.stopped?.dontAsk;
  const where = d?.project ? `project ${d.project}` : "every project";
  const saved = !d
    ? ""
    : d.ok
      ? ` {dont_ask: ${d.kind}, ${where}}`
      : ` {dont_ask not saved: ${d.kind}}`;
  const w = r.stopped?.stopWatch;
  const unwatched = !w
    ? ""
    : ` {stop_watching${w.ok ? "" : " not saved"}: ${w.item}}`;
  return `${decision} ${r.approval.action}: ${r.approval.summary}${saved}${unwatched} [${id}]`;
}

export function noteDontAsk(
  store: Pick<NotificationStore, "add">,
  a: { action: string; id: string; dontAskAt?: DontAskAt },
  project: string | undefined,
  error?: string,
): void {
  const only = error ? undefined : a.dontAskAt?.project;
  const category = a.dontAskAt?.category;
  const vars = {
    ...(category ? { category } : { kind: a.action }),
    ...(error ? { error } : {}),
    ...(only ? { project: only } : {}),
  };
  const saved = only ? "bell.m.dontAskIn" : "bell.m.dontAsk";
  const failed = "bell.m.dontAskFailed";
  const group = category ? "Group" : "";
  store.add({
    kind: "service",
    subject: `record:dont-ask-${a.id}`,
    scope: `workspace/${project ?? "den-server"}`,
    text: error
      ? `Den couldn't save "just do it next time" for ${a.action}: ${error}`
      : `You stopped Den asking about ${a.action}. It just does it now.`,
    msg: {
      key: category
        ? `${error ? failed : saved}${group}`
        : error
          ? failed
          : saved,
      vars,
    },
    read: true,
    link: rowLink(a.action, a.dontAskAt ?? {}),
  });
}
