import semver from "semver";
import type { UpdateState } from "./den-update.js";
import { settingsPass, type SettingsPassDeps } from "./settings-pass.js";
import type { RoleWhy } from "./maintainer.js";
import type { PinStep } from "./pin-commit.js";
import type { NotificationStore } from "../notifications/notifications.js";
import type { UpdateTick } from "./update-check-state.js";
import { UPDATE_WAIT_CHECKS_DEFAULT } from "../shared/den-config.js";
import { allowWait } from "./self-update.js";

export {
  firstCheckDelay,
  readCheckState,
  scheduleUpdateChecks,
  selfUpdateSummary,
  tickBegun,
  tickText,
  updateCheckFile,
  writeCheckState,
  type CheckState,
  type CheckTimers,
  type UpdateTick,
} from "./update-check-state.js";

export type UpdateWait =
  | "updating"
  | "approval"
  | "permission"
  | "asked"
  | "busy";

export function waitsOnPerson(w: UpdateWait | null): boolean {
  return w === "permission" || w === "asked" || w === "approval";
}

const WAIT_TEXT: Record<UpdateWait, string> = {
  updating: "an update is under way",
  approval: "an Allow is waiting for the person",
  permission: "the Den agent is waiting on its person's Allow",
  asked: "the Den agent asked its person a question",
  busy: "the Den agent is in the middle of a turn",
};

export interface WaitDetail {
  what: string;
  since: string;
}

export function waitText(why: UpdateWait, at?: WaitDetail | null): string {
  const base = WAIT_TEXT[why];
  if (!at || (why !== "permission" && why !== "asked")) return base;
  return `${base}: ${at.what || "(no text)"} since ${at.since}`;
}

export const UPDATE_WAIT_SUBJECT = "record:den-update-wait";

export function updateWaitNotes(
  store: Pick<NotificationStore, "add" | "remove">,
  title: string,
): {
  note(
    version: string,
    why: UpdateWait,
    needsYou: boolean,
    at?: WaitDetail | null,
  ): void;
  done(): void;
} {
  const done = () =>
    void store.remove((n) => n.subject === UPDATE_WAIT_SUBJECT);
  return {
    note(version, why, needsYou, at) {
      done();
      const asked = why === "asked";
      const head = `${title}'s update to ${version} waits: the ${title} agent`;
      const base = asked
        ? `${head} asked you a question`
        : `${head} is waiting on your Allow`;
      store.add({
        kind: needsYou ? "waiting" : "service",
        subject: UPDATE_WAIT_SUBJECT,
        scope: "workspace/den-server",
        text: at ? `${base}: ${at.what} (since ${at.since})` : base,
        msg: at
          ? {
              key: asked
                ? "bell.m.updateWaitsAskedWhat"
                : "bell.m.updateWaitsWhat",
              vars: { v: version, what: at.what, since: at.since },
            }
          : {
              key: asked ? "bell.m.updateWaitsAsked" : "bell.m.updateWaits",
              vars: { v: version },
            },
        link: "/server-agent",
      });
    },
    done,
  };
}

export const SECURITY_UPDATE_SUBJECT = "record:den-update-security";

export function securityUpdateNote(
  store: Pick<NotificationStore, "add">,
  title: string,
  agent: string,
  version: string,
): void {
  store.add({
    kind: "service",
    subject: SECURITY_UPDATE_SUBJECT,
    scope: "workspace/den-server",
    text: `${title} updated for a security fix while ${agent} was waiting on you; its question is still open`,
    msg: { key: "bell.m.updatedSecurity", vars: { agent, v: version } },
    link: "/server-agent",
  });
}

export const BACK_NOTE_HELD_SUBJECT = "record:den-back-note-held";

export function backNoteHeldNote(
  store: Pick<NotificationStore, "add">,
  title: string,
  agent: string,
): void {
  store.add({
    kind: "service",
    subject: BACK_NOTE_HELD_SUBJECT,
    scope: "workspace/den-server",
    text: `${title} is back; its note to ${agent} waits until you answer ${agent} in its terminal`,
    msg: { key: "bell.m.backNoteHeld", vars: { agent } },
    link: "/server-agent",
  });
}

export const TOOLS_NOTE_HELD_SUBJECT = "record:hub-tools-note-held";

export function toolsNoteHeldNote(
  store: Pick<NotificationStore, "add">,
  title: string,
  agent: string,
  workspace: string,
): void {
  store.add({
    kind: "service",
    subject: `${TOOLS_NOTE_HELD_SUBJECT}:${agent}`,
    scope: `workspace/${workspace}`,
    text: `${title} reconnected Hub's tools for ${agent}; its note waits until you answer ${agent} in its terminal`,
    msg: { key: "bell.m.toolsNoteHeld", vars: { agent } },
    link: "/agents",
  });
}

export const TOOLS_LIST_FAILED_SUBJECT = "record:hub-tools-list-failed";

export function toolsListFailedNote(
  store: Pick<NotificationStore, "add">,
  title: string,
  agent: string,
  workspace: string,
  error: string,
): void {
  store.add({
    kind: "service",
    subject: `${TOOLS_LIST_FAILED_SUBJECT}:${agent}`,
    scope: `workspace/${workspace}`,
    text: `${agent} can't use Hub's tools: ${error}. ${title} restarted it once; restart it from Agents once Hub is fixed`,
    msg: { key: "bell.m.toolsListFailed", vars: { agent } },
    link: "/agents",
  });
}

export function clearToolsNotesHeld(
  store: Pick<NotificationStore, "remove">,
): number {
  return store.remove((x) =>
    x.subject.startsWith(`${TOOLS_NOTE_HELD_SUBJECT}:`),
  );
}

export const RESTARTED_WORKING_SUBJECT = "record:den-update-restarted-working";

export function restartedWhileWorkingNote(
  store: Pick<NotificationStore, "add">,
  title: string,
  agent: string,
  version: string,
): void {
  store.add({
    kind: "service",
    subject: RESTARTED_WORKING_SUBJECT,
    scope: "workspace/den-server",
    text: `${title} restarted to finish an update while ${agent} was working`,
    msg: { key: "bell.m.restartedWhileWorking", vars: { agent, v: version } },
    link: "/server-agent",
  });
}

export const RESTART_HOLD_EVERY_MS = 5_000;

export async function holdRestart(d: {
  waitWhy(): Promise<UpdateWait | null>;
  maxMs: number;
  everyMs?: number;
  now?(): number;
  sleep?(ms: number): Promise<void>;
  log?(line: string): void;
  timedOut?(why: UpdateWait): void;
  keepAlive?(): void;
}): Promise<{ heldMs: number; timedOut: UpdateWait | null }> {
  const now = d.now ?? Date.now;
  const sleep =
    d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const every = Math.max(1, d.everyMs ?? RESTART_HOLD_EVERY_MS);
  const start = now();
  for (;;) {
    const why = await d.waitWhy().catch(() => "busy" as const);
    const held = now() - start;
    if (!why) return { heldMs: held, timedOut: null };
    if (held >= d.maxMs) {
      d.log?.(
        `update check: the update's restart waited ${Math.round(held / 1000)} s (${WAIT_TEXT[why]}): it restarts anyway after ${Math.round(d.maxMs / 1000)} s, server_agent.update_restart_wait_seconds`,
      );
      d.timedOut?.(why);
      return { heldMs: held, timedOut: why };
    }
    try {
      d.keepAlive?.();
    } catch {
      /* empty */
    }
    await sleep(Math.min(every, d.maxMs - held));
  }
}

export function isUpdateAsk(n: {
  subject: string;
  msg?: { key: string; vars?: Record<string, string | number> };
}): boolean {
  return (
    n.subject.startsWith("record:den-update-") &&
    (n.msg?.key === "bell.m.updateOut" || n.msg?.key === "bell.m.teamMovedAsk")
  );
}

export function staleUpdateAsk(
  n: Parameters<typeof isUpdateAsk>[0],
  have: string,
): boolean {
  const v = String(n.msg?.vars?.v ?? "");
  return (
    isUpdateAsk(n) &&
    !!semver.valid(v) &&
    !!semver.valid(have) &&
    semver.lte(v, have)
  );
}

export interface UpdateCheckDeps {
  running(): string | null;
  latest(): Promise<string | null>;
  pinned(): string | null;
  remotePin?(): Promise<string | null | false>;
  teamMode?(): FollowMode;
  settingsChange?: SettingsPassDeps["settingsChange"];
  askRestart?: SettingsPassDeps["askRestart"];
  restartForSettings?: SettingsPassDeps["restartForSettings"];
  takeSettings?: SettingsPassDeps["takeSettings"];
  role(): "lead" | "follower";
  maintainerWhy?(): RoleWhy;
  noMaintainerNote?(): void;
  mode(): "ask" | "auto";
  cantUpdate(): string | null;
  last(): UpdateState | null;
  idle(): Promise<boolean>;
  waitWhy?(): Promise<UpdateWait | null>;
  waitWhat?(): WaitDetail | null;
  waitPast?(): Promise<UpdateWait | null>;
  waitPastAllow?(pastPerson: boolean): Promise<UpdateWait | null>;
  allowWaitMs?(): number;
  now?(): number;
  security?(version: string): Promise<boolean | null>;
  securitySkipsQuestions?(): boolean;
  securitySkipsBusy?(): boolean;
  securityNote?(version: string, why: "asked" | "permission"): void;
  waitChecks?(): number;
  log?(line: string): void;
  waitNote?(
    version: string,
    why: UpdateWait,
    needsYou: boolean,
    at?: WaitDetail | null,
  ): void;
  waitDone?(): void;
  pinState?(): Promise<"committed" | "uncommitted" | null>;
  pinNote?(version: string, why: UpdateWait | null): void;
  pinDone?(): void;
  pinCommit?(version: string): Promise<PinStep>;
  pinNotice?(step: PinStep): void;
  update(
    version: string,
    reason: string,
    opts?: { security: boolean; pastAllow?: true },
  ): Promise<{
    ok: boolean;
    error?: string;
    rollbackFailed?: import("./den-update.js").RollbackFailed;
  }>;
  ask(version: string, reason: string): Promise<boolean> | boolean;
  notice(
    version: string,
    text: string,
    msg: { key: string; vars: Record<string, string> },
  ): void;
}

export interface UpdateCheck {
  tick(): Promise<UpdateTick>;
}

const saidNone = new WeakSet<UpdateCheckDeps>();

function sayNoMaintainer(d: UpdateCheckDeps): void {
  if (saidNone.has(d) || d.maintainerWhy?.() !== "none") return;
  saidNone.add(d);
  d.log?.(
    "update check: nobody maintains this Den's version, so it no longer follows new Den releases",
  );
  d.noMaintainerNote?.();
}

export type FollowMode = "notify" | "ask" | "auto" | "off";

function modeFor(d: UpdateCheckDeps, lead: boolean): FollowMode {
  return lead ? d.mode() : (d.teamMode?.() ?? d.mode());
}

async function teamNotice(
  d: UpdateCheckDeps,
  lead: boolean,
  want: string,
  have: string,
  notify = false,
): Promise<void> {
  if (lead)
    return d.notice(
      want,
      `Den ${want} is out. Allow the update when it suits you (this install runs ${have}).`,
      { key: "bell.m.updateOut", vars: { v: want, have } },
    );
  const text = `This Den's version moved to ${want}`;
  d.notice(want, text, {
    key: notify ? "bell.m.teamMoved" : "bell.m.teamMovedAsk",
    vars: { v: want },
  });
}

async function teamQuiet(
  d: UpdateCheckDeps,
  lead: boolean,
  want: string,
  have: string,
  asked: Set<string>,
): Promise<UpdateTick | null> {
  const mode = modeFor(d, lead);
  if (mode !== "off" && mode !== "notify") return null;
  if (mode === "notify" && !asked.has(want)) {
    asked.add(want);
    await teamNotice(d, lead, want, have, true);
  }
  return {
    did: "skipped",
    version: want,
    why: `the pin moved to ${want}; this Den's setting is ${mode}`,
  };
}

async function target(d: UpdateCheckDeps): Promise<string | null> {
  const remote = await d.remotePin?.().catch(() => null);
  if (remote !== false) sayNoMaintainer(d);
  if (remote) return remote;
  return remote === false ? d.latest().catch(() => null) : d.pinned();
}

function newer(want: string | null, have: string): want is string {
  return !!want && !!semver.valid(want) && !!semver.valid(have)
    ? semver.gt(want, have)
    : false;
}

function onUnlessOff(read: () => boolean | undefined): boolean {
  try {
    return read() ?? true;
  } catch {
    return false;
  }
}

function waitReader(d: UpdateCheckDeps) {
  let turnRead = false;
  const waitPast = async (
    read: () => Promise<UpdateWait | null>,
  ): Promise<UpdateWait | null> => {
    turnRead = false;
    try {
      const w = await read();
      turnRead = w === "busy";
      return w;
    } catch {
      return "busy";
    }
  };
  const waitWhy = async (): Promise<UpdateWait | null> => {
    if (d.waitWhy) return waitPast(() => d.waitWhy!());
    turnRead = false;
    return (await d.idle().catch(() => false)) ? null : "busy";
  };
  return { waitWhy, waitPast, turnRead: () => turnRead };
}

export function updateCheck(d: UpdateCheckDeps): UpdateCheck {
  const asked = new Set<string>();
  let lastWhy: string | null = null;
  let personPasses = 0;
  let noted = true;
  const allows = allowWait(
    () => d.allowWaitMs?.() ?? Infinity,
    () => (d.now ?? Date.now)(),
  );
  const turns = waitReader(d);
  const { waitWhy, waitPast } = turns;
  const notWaiting = () => {
    lastWhy = null;
    personPasses = 0;
    if (noted) {
      noted = false;
      d.waitDone?.();
    }
  };
  const marks = new Map<string, boolean>();
  const marked = async (v: string): Promise<boolean> => {
    if (!d.security) return false;
    const known = marks.get(v);
    if (known !== undefined) return known;
    const m = await d.security(v).catch(() => null);
    if (m === null) return false;
    marks.set(v, m);
    return m;
  };
  const skipsQuestions = () => onUnlessOff(() => d.securitySkipsQuestions?.());
  const skipsBusy = () => onUnlessOff(() => d.securitySkipsBusy?.());
  let pinUncommitted = 0;
  let pinNoted: string | null = null;
  let pinElsewhere: string | null = null;
  const checkPin = async (have: string) => {
    if (!d.pinState || d.pinned() !== have || pinElsewhere === have) return;
    const st = await d.pinState().catch(() => null);
    if (st !== "uncommitted") {
      pinUncommitted = 0;
      if (pinNoted) {
        pinNoted = null;
        d.pinDone?.();
        if (st === "committed")
          d.log?.(`update check: the pin of ${have} is committed`);
      }
      return;
    }
    pinUncommitted += 1;
    if (pinUncommitted < 2 || pinNoted === have) return;
    pinNoted = have;
    const why = await waitWhy();
    d.log?.(
      `update check: Den ${have} runs, but its pin isn't committed in the distribution's folder` +
        (waitsOnPerson(why) ? ` (${WAIT_TEXT[why!]})` : ""),
    );
    d.pinNote?.(have, why);
  };
  let pinSkipped: string | null = null;
  const commitPin = async (have: string) => {
    if (!d.pinCommit || d.role() !== "lead" || d.pinned() !== have) return;
    const last = d.last();
    if (!last || last.state !== "good" || last.to !== have) return;
    const r = await d.pinCommit(have).catch(
      (e: unknown): PinStep => ({
        did: "skipped",
        version: have,
        why: e instanceof Error ? e.message : String(e),
      }),
    );
    if (
      r.did === "pr" ||
      r.did === "branch_pushed" ||
      r.did === "held" ||
      (r.did === "done" && r.how === "pr")
    )
      pinElsewhere = have;
    switch (r.did) {
      case "pr":
        d.log?.(
          `update check: the pin of ${have} is on ${r.branch}, pull request ${r.url}`,
        );
        d.pinNotice?.(r);
        return;
      case "branch_pushed":
      case "held":
        if (r.first) {
          d.log?.(
            r.did === "held"
              ? `update check: the pin of ${have} waits for the person's Allow (approval policy)`
              : `update check: the pin of ${have} is on ${r.branch}, but no pull request: ${r.why}`,
          );
          d.pinNotice?.(r);
        }
        return;
      case "pushed":
        d.log?.(
          `update check: the pin of ${have} is committed and pushed (${r.sha.slice(0, 12)})`,
        );
        d.pinNotice?.(r);
        return;
      case "push_failed":
      case "commit_failed":
        if (r.first) {
          d.log?.(
            `update check: the pin of ${have}: ${r.did.replace("_", " ")}: ${r.why}`,
          );
          d.pinNotice?.(r);
        }
        return;
      case "skipped":
        if (pinSkipped === `${have} ${r.why}`) return;
        pinSkipped = `${have} ${r.why}`;
        d.log?.(
          `update check: the pin of ${have} isn't Den's to commit: ${r.why}`,
        );
        return;
      default:
        return;
    }
  };
  return {
    async tick() {
      const have = d.running();
      if (!have) return { did: "current" };
      await commitPin(have);
      await checkPin(have);
      const no = d.cantUpdate();
      if (no) return { did: "skipped", why: no };
      const lead = d.role() === "lead";
      const want = lead ? await d.latest().catch(() => null) : await target(d);
      if (!newer(want, have)) {
        notWaiting();
        if (!lead) await settingsPass(d);
        return { did: "current" };
      }
      const last = d.last();
      if (
        last &&
        last.to === want &&
        (last.state === "rolled_back" || last.state === "rollback_failed")
      )
        return {
          did: "skipped",
          version: want,
          why: `${want} rolled back here before${last.why ? ` (${last.why})` : ""}; a newer version is tried when it is out`,
        };
      const reason = lead
        ? `Den ${want} is out (this install runs ${have})`
        : `the distribution is pinned to ${want} (this install runs ${have})`;
      const quiet = await teamQuiet(d, lead, want, have, asked);
      if (quiet) return quiet;
      if (modeFor(d, lead) === "ask") {
        if (!asked.has(want)) {
          asked.add(want);
          await d.ask(want, reason);
          await teamNotice(d, lead, want, have);
        }
        return { did: "asked", version: want };
      }
      let wait = await waitWhy();
      let past: "asked" | "permission" | null = null;
      let crossed: "asked" | "permission" | null = null;
      let pastAllow = false;
      if (
        (wait === "asked" || wait === "permission") &&
        d.waitPast &&
        skipsQuestions() &&
        (await marked(want))
      ) {
        const was = wait;
        wait = await waitPast(d.waitPast);
        if (!wait) past = was;
        else if (wait === "approval") crossed = was;
      }
      if (wait === "approval") {
        if (d.waitPastAllow && allows.over(want)) {
          const read = d.waitPastAllow;
          wait = await waitPast(() => read(crossed !== null));
          pastAllow = wait !== "approval";
          if (pastAllow) past = crossed;
        }
      } else if (wait !== "asked" && wait !== "permission") allows.reset();
      let pastTurn = false;
      if (
        wait === "busy" &&
        turns.turnRead() &&
        skipsBusy() &&
        (await marked(want))
      ) {
        wait = null;
        pastTurn = true;
      }
      if (wait) {
        const at = waitsOnPerson(wait)
          ? (() => {
              try {
                return d.waitWhat?.() ?? null;
              } catch {
                return null;
              }
            })()
          : null;
        const said = waitText(wait, at);
        if (said !== lastWhy) {
          lastWhy = said;
          d.log?.(`update check: Den ${want} waits: ${said}`);
        }
        if (waitsOnPerson(wait)) {
          personPasses += 1;
          noted = true;
          d.waitNote?.(
            want,
            wait,
            personPasses >= (d.waitChecks?.() ?? UPDATE_WAIT_CHECKS_DEFAULT),
            at,
          );
        } else {
          personPasses = 0;
          if (noted) {
            noted = false;
            d.waitDone?.();
          }
        }
        return {
          did: "waiting",
          version: want,
          why: said,
          wait,
        };
      }
      notWaiting();
      if (past)
        d.log?.(
          `update check: Den ${want} is a security release: it updates past ${WAIT_TEXT[past]}`,
        );
      if (pastTurn)
        d.log?.(
          `update check: Den ${want} is a security release: it updates while ${WAIT_TEXT.busy}; the restart waits for the turn to end`,
        );
      if (pastAllow)
        d.log?.(
          `update check: Den ${want} doesn't wait longer for a pending Allow (server_agent.update_allow_wait_minutes); the request is kept`,
        );
      const security = !!past || pastTurn;
      const r = await d
        .update(want, reason, {
          security,
          ...(pastAllow ? { pastAllow: true as const } : {}),
        })
        .catch((e: unknown) => ({
          ok: false,
          error: e instanceof Error ? e.message : String(e),
        }));
      if (r.ok) {
        if (!security) return { did: "updating", version: want };
        if (past) d.securityNote?.(want, past);
        return { did: "updating", version: want, security: true };
      }
      const why = r.error ?? "the update didn't run";
      const rb = "rollbackFailed" in r ? r.rollbackFailed : undefined;
      if (rb)
        d.notice(
          want,
          `Den couldn't update to ${want}, and the rollback failed too: Den ${rb.from} may not start. Put the pin back on ${rb.from} in ${rb.root} and run npm install there. Why: ${rb.why}`,
          {
            key: "bell.m.updateRollbackFailed",
            vars: { v: want, from: rb.from, root: rb.root, why: rb.why },
          },
        );
      else
        d.notice(want, `Den couldn't update to ${want}: ${why}`, {
          key: "bell.m.updateFailed",
          vars: { v: want, why },
        });
      return { did: "failed", version: want, why };
    },
  };
}
