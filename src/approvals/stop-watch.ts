import {
  readPolicySetting,
  watchedTarget,
  writeTargets,
  type PolicyKind,
  type PolicySetting,
  type SettingCategory,
} from "./approval-policy.js";
import {
  DONT_ASK,
  isKindRow,
  type DontAsk,
  type DontAskAt,
  type PolicyAsk,
} from "./dont-ask.js";
import type { NotificationStore } from "../notifications/notifications.js";

export const STOP_WATCHING = "stop_watching";

export const SAVE_CHOICES: readonly string[] = [DONT_ASK, STOP_WATCHING];

export interface CardSaves {
  dontAskAt?: DontAskAt;
  stopWatchAt?: StopWatchAt;
}

export interface CardSavers {
  dontAsk: DontAsk;
  stopWatch: StopWatch;
}

export const savesOf = ({ dontAskAt, stopWatchAt }: CardSaves): CardSaves => ({
  ...(dontAskAt ? { dontAskAt } : {}),
  ...(stopWatchAt ? { stopWatchAt } : {}),
});

export type WatchList = "project" | "install";

export interface StopWatchAt {
  item: string;
  from: WatchList[];
  still: boolean;
  project?: string;
  askAnyway?: boolean;
  category?: SettingCategory;
}

export interface StopSaid {
  item: string;
  ok: boolean;
  still: boolean;
  from: WatchList[];
  project?: string;
  error?: string;
}

interface Card {
  action: string;
  id: string;
  args: Readonly<Record<string, unknown>>;
  stopWatchAt?: StopWatchAt;
}

export interface StopWatch {
  offered(
    action: string,
    project: string | undefined,
    ask: PolicyAsk,
    askAnyway: boolean,
  ): StopWatchAt | null;
  stop(a: Card): StopSaid | null;
}

const nameOf = (target: string) => target.slice(target.indexOf(":") + 1);
const repoName = (target: string) => nameOf(target).split("/").pop();

function sameThing(item: string, targets: readonly string[]): string[] {
  const repo = item.startsWith("repo:");
  return targets.filter(
    (t) =>
      t === item ||
      (repo && t.startsWith("repo:") && repoName(t) === repoName(item)),
  );
}

export function stopWatchDeps(o: {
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
  note: (a: Card, said: StopSaid) => void;
}): StopWatch {
  const current = (project?: string): PolicySetting =>
    readPolicySetting(o.read(project)) ?? {};
  const plan = (
    action: string,
    project: string | undefined,
    ask: PolicyAsk,
    askAnyway: boolean,
    asked?: string,
  ) => {
    const install = current();
    const own = project ? current(project) : undefined;
    const targets = writeTargets(action, ask.args ?? {}, project);
    const item =
      asked ??
      watchedTarget(targets, [...(own?.watch ?? []), ...(install.watch ?? [])]);
    if (!item) return null;
    const same = sameThing(item, targets);
    const from: WatchList[] = [];
    const without = (cur: PolicySetting, list: WatchList): PolicySetting => {
      const kept = (cur.watch ?? []).filter(
        (w) => !same.some((t) => watchedTarget([t], [w])),
      );
      if (kept.length === (cur.watch ?? []).length) return cur;
      from.push(list);
      const next: PolicySetting = { ...cur, watch: kept };
      if (!kept.length) delete next.watch;
      return next;
    };
    const nextOwn = own ? without(own, "project") : undefined;
    const nextInstall = without(install, "install");
    const p = o.policy(action, project, false, ask, nextInstall, nextOwn);
    const still = p.kind === "ask" || (askAnyway && !isKindRow(action, p.from));
    return { item, from, still, nextOwn, nextInstall };
  };
  return {
    offered(action, project, ask, askAnyway) {
      try {
        const at = plan(action, project, ask, askAnyway);
        if (!at?.from.length) return null;
        return {
          item: at.item,
          from: at.from,
          still: at.still,
          ...(project ? { project } : {}),
          ...(askAnyway ? { askAnyway } : {}),
          ...(ask.category ? { category: ask.category } : {}),
        };
      } catch {
        return null;
      }
    },
    stop(a) {
      const at = a.stopWatchAt;
      if (!at) return null;
      const ask: PolicyAsk = {
        args: { ...a.args },
        ...(at.category ? { category: at.category } : {}),
      };
      const where = at.project ? { project: at.project } : {};
      let said: StopSaid;
      try {
        const now = plan(
          a.action,
          at.project,
          ask,
          at.askAnyway === true,
          at.item,
        )!;
        for (const list of now.from)
          if (list === "install") o.write(now.nextInstall, undefined);
          else o.write(now.nextOwn!, at.project);
        const { item, from, still } = now;
        said = { item, ok: true, still, from, ...where };
      } catch (e) {
        said = {
          item: at.item,
          ok: false,
          still: true,
          from: at.from,
          ...where,
          error: (e as Error).message,
        };
      }
      try {
        o.note(a, said);
      } catch {
        return said;
      }
      return said;
    },
  };
}

export function noteStopWatch(
  store: Pick<NotificationStore, "add">,
  a: { action: string; id: string },
  project: string | undefined,
  said: StopSaid,
): void {
  const item = nameOf(said.item);
  const own =
    said.from.length === 1 && said.from[0] === "project"
      ? said.project
      : undefined;
  const key = !said.ok
    ? "bell.m.stopWatchFailed"
    : said.still
      ? "bell.m.stopWatchStill"
      : "bell.m.stopWatch";
  store.add({
    kind: "service",
    subject: `record:stop-watch-${a.id}`,
    scope: `workspace/${project ?? "den-server"}`,
    text: said.ok
      ? `You stopped watching ${item}.`
      : `Den couldn't stop watching ${item}: ${said.error}`,
    msg: {
      key,
      vars: { item, ...(said.error ? { error: said.error } : {}) },
    },
    read: true,
    link: own
      ? `/?settings=workspace.approvals_watch&project=${encodeURIComponent(own)}`
      : "/?settings=agents.approvals_watch",
  });
}
