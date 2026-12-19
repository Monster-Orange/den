import {
  busy,
  fallBackToIdle,
  idle,
  promptFallback,
  promptMissedLong,
} from "./busy-reason.js";
export { busyReasonOf, promptFallback } from "./busy-reason.js";
export { agentDialogKind, agentScreenShowsDialog } from "./screen-dialog.js";
import { usage, type AgentsResolved, refused, AgentError } from "./deps-cli.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import {
  lookUntil,
  boxAsPressed,
  underAsPressed,
  keepTyped,
  holdsOurs,
  echoes,
  settledScreen,
  screenOf,
  tookItLate,
  onlyOurs,
  ownTextShown,
  recallTyped,
  takePressedThrough,
  settleOwnText,
  takeBackTyped,
  UNSENT_MS,
  pressEnter,
  sameBox,
  SEEN_MS,
  underPrompt,
} from "./typed-box-cli.js";
import {
  promptOnScreen,
  type TypingCheck,
  typingCheck,
  typedCheck,
  markOnScreen,
  footerLength,
  inputLineEmpty,
  inputLineWords,
  trustPromptIn,
  plainTerminalText,
  trustAnswerKey,
} from "../shared/agents/trust-prompt.js";
import { type HostClient, HostError } from "../sessions/client.js";
import { softNewlineSeq } from "../shared/agents/catalog.js";
import {
  readRecord,
  type AgentRecord,
  writeRecord,
  listRecords,
} from "../shared/agents/records.js";
import {
  isServerScope,
  SERVER_AGENT_ID,
} from "../shared/agents/server-agent.js";
import { sessionOf, ptyOrRefuse } from "./start-cli.js";
import {
  clearDraft,
  draftPending,
  clearDraftSeenEmpty,
} from "../shared/agents/draft-input.js";
import { agentTurnBusy } from "./lifecycle-cli.js";
import { retypeGate } from "./retype-gate.js";
import { draftCleared } from "./draft-wait.js";
import { NotificationStore } from "../notifications/notifications.js";
import { agentPagePath } from "../shared/agent-links.js";
import type { SessionInfo } from "../sessions/types.js";
import { checkWorkspaceName } from "./rows-cli.js";
import * as path from "path";
import * as fs from "fs";
import { withClient } from "../sessions/sessions-command.js";
import { sessionName } from "../sessions/names.js";
import {
  operatorStubArgv,
  operatorStubEnv,
} from "../test-installs/test-operator.js";

export const MAX_INSTRUCTION = 8000;

export function checkInstruction(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw usage("instruction must be a string");
  const t = v.replace(/\r\n?/g, "\n").trim();
  if (!t) return null;
  if (t.length > MAX_INSTRUCTION)
    throw usage(`instruction must be at most ${MAX_INSTRUCTION} characters`);
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(t))
    throw usage("instruction can't have control characters");
  return t;
}

export const READY_QUIET_MS = 800;
export const READY_MAX_MS = 30_000;
const PASTE_ON = "\x1b[?2004h";
const PASTE_OFF = "\x1b[?2004l";

export function instructionBytes(
  text: string,
  said: string,
  softNewline: string,
): { body: string; enter: string } {
  const paste = said.lastIndexOf(PASTE_ON) > said.lastIndexOf(PASTE_OFF);
  return {
    body: paste
      ? `\x1b[200~${text}\x1b[201~`
      : text.split("\n").join(softNewline),
    enter: "\r",
  };
}

export function personDialogOnScreen(runtime: string, screen: string): boolean {
  const rt = getRuntime(runtime);
  return (
    promptOnScreen(screen, rt?.permissionPrompt) ||
    promptOnScreen(screen, rt?.trustPrompt)
  );
}

export function agentScreenCheck(
  runtime: string,
  screen: string,
  own?: string,
): TypingCheck {
  return typingCheck(screen, getRuntime(runtime), own);
}

const notAtPrompt = new Set<string>();

export function heldNotAtPrompt(id: string): boolean {
  return notAtPrompt.has(id);
}

const draftHeld = new Set<string>();

export function heldForDraft(id: string): boolean {
  return draftHeld.has(id);
}

export function draftWaiting(id: string): number {
  return draftHeld.has(id) ? (typingQueued.get(id) ?? 0) : 0;
}

type PressCtx = {
  rt: ReturnType<typeof getRuntime>;
  runtime: string;
  text: string;
  now: string;
  enter: Parameters<typeof pressEnter>[2];
  held?: () => boolean;
  forget: () => void;
  footer: number;
  lenient?: boolean;
  mine: ReturnType<typeof recallTyped>;
  dir: string;
};

async function pressTyped(
  c: HostClient,
  sessionId: string,
  x: PressCtx,
): Promise<boolean> {
  const { rt, runtime, text, now, dir } = x;
  const before = underPrompt(now);
  const last = await screenOf(c, sessionId);
  const at = typedCheck(last, rt, text, x.footer);
  const unmarked = x.lenient && at === "not_at_prompt" && !markOnScreen(last);
  const inBox = !sameBox(now, text, before) || sameBox(last, text, before);
  if (!unmarked && (at !== "ok" || !inBox)) {
    if (x.mine) keepTyped(dir, sessionId, { ...x.mine, seen: true });
    return false;
  }
  if (x.mine)
    keepTyped(dir, sessionId, {
      ...x.mine,
      seen: true,
      pressed: before,
      pressedBox: boxAsPressed(now),
      pressedUnder: underAsPressed(now),
      echoed: echoes(now, text),
    });
  if (x.held?.()) return false;
  const gone = (y: string) =>
    !rt?.inputPrompt ||
    agentScreenCheck(runtime, y) === "dialog" ||
    !sameBox(y, text, before);
  if (await pressEnter(c, sessionId, x.enter, gone, rt)) {
    x.forget();
    return true;
  }
  return false;
}

export async function sendFirstInstruction(
  d: AgentsResolved,
  sessionId: string,
  runtime: string,
  text: string,
  o: {
    quietMs?: number;
    maxMs?: number;
    onDialog?: () => void;
    onNotAtPrompt?: () => void;
    held?: () => boolean;
    deliveryId?: string;
    lenient?: boolean;
  } = {},
): Promise<boolean> {
  const lax = (c: TypingCheck): TypingCheck =>
    o.lenient && c === "not_at_prompt" ? "ok" : c;
  const quiet = o.quietMs ?? READY_QUIET_MS;
  const max = o.maxMs ?? READY_MAX_MS;
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    if (!c) return false;
    const rt = getRuntime(runtime);
    const dir = d.stateDir();
    const forget = () => keepTyped(dir, sessionId, undefined);
    let left = recallTyped(dir, sessionId);
    let retyped = 0;
    let resume =
      !!left && left.text === text && Date.now() - left.at < UNSENT_MS;
    const look = (s: string): TypingCheck => {
      if (resume) return lax(typedCheck(s, rt, text, left?.footer));
      const c = agentScreenCheck(runtime, s, left ? text : "");
      return markOnScreen(s) ? c : lax(c);
    };
    const seen = await settledScreen(c, sessionId, { quiet, max }, look);
    if (!seen) return false;
    let { said, check } = seen;
    if (resume && check === "not_at_prompt") {
      resume = false;
      check = agentScreenCheck(runtime, said, text);
    }
    if (check === "dialog") {
      if (left) keepTyped(dir, sessionId, { ...left, covered: true });
      o.onDialog?.();
      return false;
    }
    if (check === "ok" && tookItLate(said, rt, left, text)) {
      forget();
      return true;
    }
    if (!left && onlyOurs(said, text))
      left = { text, at: Date.now(), footer: 0 };
    if (!resume && left) {
      const found = await settleOwnText(c, sessionId, rt, {
        left,
        said,
        check,
        forget,
        held: o.held,
        mayRetype: retypeGate(d, sessionId, left, (r) => agentTurnBusy(d, r)),
      });
      if (!found) return false;
      ({ said, check } = found);
      retyped = found.retyped ?? 0;
    }
    if (check !== "ok") {
      o.onNotAtPrompt?.();
      return false;
    }
    if (o.held?.()) return false;
    const under = resume ? left!.pressed : undefined;
    if (under !== undefined && !sameBox(said, text, under)) {
      forget();
      return true;
    }
    if (under !== undefined && underAsPressed(said) !== left!.pressedUnder)
      return false;
    if (!resume && inputLineWords(said, rt, true)) {
      o.onNotAtPrompt?.();
      return false;
    }
    const soft = softNewlineSeq(rt?.catalog);
    const b = instructionBytes(text, said, soft);
    const footer = resume ? left!.footer : footerLength(said);
    if (!resume) {
      const last = await screenOf(c, sessionId);
      const seenLast = look(last);
      if (seenLast === "dialog") {
        o.onDialog?.();
        return false;
      }
      if (seenLast !== "ok" || inputLineWords(last, rt, true)) {
        o.onNotAtPrompt?.();
        return false;
      }
      c.write(sessionId, Buffer.from(b.body, "utf-8"));
      keepTyped(dir, sessionId, {
        text,
        at: Date.now(),
        footer,
        ...(retyped ? { retyped } : {}),
        ...(o.deliveryId ? { deliveryId: o.deliveryId } : {}),
      });
    }
    const shows = (x: string) =>
      lax(typedCheck(x, rt, text, footer)) !== "not_at_prompt";
    const now = await lookUntil(c, sessionId, SEEN_MS, shows);
    const typed = lax(typedCheck(now, rt, text, footer));
    const mine = recallTyped(dir, sessionId);
    if (typed === "dialog") {
      if (mine) keepTyped(dir, sessionId, { ...mine, covered: true });
      o.onDialog?.();
      return false;
    }
    if (typed !== "ok") {
      o.onNotAtPrompt?.();
      return false;
    }
    if (
      await pressTyped(c, sessionId, {
        rt,
        runtime,
        text,
        now,
        enter: b.enter,
        held: o.held,
        forget,
        footer,
        lenient: o.lenient,
        mine,
        dir,
      })
    )
      return true;
    o.onNotAtPrompt?.();
    return false;
  } catch {
    return false;
  } finally {
    c?.close();
  }
}

export async function takeBackUnsent(
  d: AgentsResolved,
  sessionId: string,
  runtime: string,
  text: string,
): Promise<void> {
  const dir = d.stateDir();
  const left = recallTyped(dir, sessionId);
  if (left?.text !== text || draftPending(sessionId)) return;
  const c = await d.connectExisting();
  if (!c) return;
  try {
    await takeBackTyped(c, sessionId, getRuntime(runtime), {
      left,
      forget: () => keepTyped(dir, sessionId, undefined),
      held: () => draftPending(sessionId),
    });
  } finally {
    c.close();
  }
}

export function agentHasDraft(d: AgentsResolved, id: string): boolean {
  const rec = readRecord(d.stateDir(), id);
  return rec ? draftPending(rec.session.id) : false;
}

export async function agentInputState(
  d: AgentsResolved,
  id: string,
  waiting: ReadonlySet<string> = new Set(),
  quietMs = 3000,
): Promise<"missing" | "stopped" | "busy" | "idle"> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || isServerScope(rec.workspace)) return "missing";
  return inputState(d, rec, waiting, quietMs);
}

export async function serverAgentInputState(
  d: AgentsResolved,
  quietMs = 3000,
): Promise<"missing" | "stopped" | "busy" | "idle"> {
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  if (!rec || !isServerScope(rec.workspace)) return "missing";
  return inputState(d, rec, new Set(), quietMs);
}

export async function serverAgentDialogOpen(
  d: AgentsResolved,
): Promise<boolean> {
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  if (!rec) return false;
  try {
    const c = await d.connectExisting();
    if (!c) return false;
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return false;
      const out = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
      return personDialogOnScreen(rec.runtime, out);
    } finally {
      c.close();
    }
  } catch {
    return true;
  }
}

export async function inputState(
  d: AgentsResolved,
  rec: AgentRecord,
  waiting: ReadonlySet<string>,
  quietMs: number,
  o: { promptCheck?: boolean } = {},
): Promise<"missing" | "stopped" | "busy" | "idle"> {
  const id = rec.id;
  try {
    if (rec.stoppedAt) return "stopped";
    const c = await d.connectExisting();
    if (!c) return "stopped";
    let live = false;
    let screen: TypingCheck = "not_at_prompt";
    let out = "";
    let sid = rec.session.id;
    let readAt = 0;
    try {
      const s = sessionOf(await c.list(), rec);
      live = Boolean(s && !s.exited);
      if (s) sid = s.ref.id;
      if (live && s) {
        readAt = Date.now();
        out = (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8");
        screen = agentScreenCheck(rec.runtime, out);
      }
    } finally {
      c.close();
    }
    if (o.promptCheck !== false) notAtPrompt.delete(id);
    if (!live) {
      clearDraft(sid);
      draftHeld.delete(id);
      return "stopped";
    }
    if (o.promptCheck !== false) {
      if (draftPending(sid) && inputLineEmpty(out, getRuntime(rec.runtime)))
        clearDraftSeenEmpty(sid, readAt);
      if (draftPending(sid)) {
        draftHeld.add(id);
        return busy(id, "draft");
      }
      draftHeld.delete(id);
    }
    if (screen === "dialog") return busy(id, "dialog");
    if (waiting.has(id)) return busy(id, "waiting");
    const turn = await agentTurnBusy(d, rec);
    if (turn === true) return busy(id, "turn");
    if (turn === null && !(await outputQuiet(d, rec.session.id, quietMs)))
      return busy(id, "recent_output");
    const left = recallTyped(d.stateDir(), sid);
    const ours =
      !!left &&
      (holdsOurs(out, left) ||
        ownTextShown(left, out, getRuntime(rec.runtime)));
    if (screen !== "ok" && o.promptCheck !== false && !ours) {
      notAtPrompt.add(id);
      if (promptMissedLong(id) && turn === false) return fallBackToIdle(id);
      return busy(id, "not_at_prompt");
    }
    if (
      o.promptCheck !== false &&
      !ours &&
      inputLineWords(out, getRuntime(rec.runtime), true)
    ) {
      notAtPrompt.add(id);
      return busy(id, "not_at_prompt");
    }
    return idle(id);
  } catch {
    return busy(id, "unreadable");
  }
}

async function outputQuiet(
  d: AgentsResolved,
  sessionId: string,
  ms: number,
): Promise<boolean> {
  const c = await d.connectExisting();
  if (!c) return false;
  try {
    const a = (await c.scrollback(sessionId, 64 * 1024)).toString("utf-8");
    await new Promise((r) => setTimeout(r, ms));
    const b = (await c.scrollback(sessionId, 64 * 1024)).toString("utf-8");
    return a.length > 0 && a === b;
  } catch {
    return false;
  } finally {
    c.close();
  }
}

export const TRUST_WAITING = "Waiting: trust this folder?";
export const TRUST_DECLINED =
  "Didn't start: this folder isn't trusted. Resume and choose Yes.";

export interface TrustEvent {
  kind: "waiting" | "answered" | "declined";
  agent: string;
  workspace: string;
}

const trustLooked = new Set<string>();

export async function trustTick(d: AgentsResolved): Promise<TrustEvent[]> {
  const out: TrustEvent[] = [];
  let c: HostClient | null = null;
  try {
    c = await d.connectExisting();
    if (!c) return out;
    const sessions = await c.list();
    const store = () => new NotificationStore(d.stateDir());
    const patch = (id: string, f: (r: AgentRecord) => AgentRecord): void => {
      const cur = readRecord(d.stateDir(), id);
      if (cur) writeRecord(d.stateDir(), f(cur));
    };
    const unask = (r: AgentRecord): AgentRecord => {
      const { trustAsked: _a, ...rest } = r;
      return rest;
    };
    const subjectOf = (id: string) => `agent:${id}`;
    const dropItem = (id: string, key: string) => {
      try {
        store().remove(
          (n) => n.subject === subjectOf(id) && n.msg?.key === key && !n.read,
        );
      } catch {
        /* empty */
      }
    };
    for (const rec of listRecords(d.stateDir())) {
      if (isServerScope(rec.workspace)) continue;
      const rt = getRuntime(rec.runtime);
      const tp = rt?.trustPrompt;
      if (!tp) continue;
      const s = sessionOf(sessions, rec);
      const name = rec.displayName || rec.persona || rec.id;
      const who = { agent: rec.id, workspace: rec.workspace };
      const link = agentPagePath(rec.workspace, rec.id);
      try {
        if (s && !s.exited) {
          const written =
            rt.conversationExists && rec.resumeToken
              ? rt.conversationExists(rec.resumeToken, d.env)
              : false;
          if (written && !rec.trustAsked) continue;
          const screen = (await c.scrollback(s.ref.id, 16 * 1024)).toString(
            "utf-8",
          );
          const on = trustPromptIn(screen, tp);
          if (on && !rec.trustAsked) {
            patch(rec.id, (r) => ({
              ...r,
              trustAsked: new Date().toISOString(),
            }));
            try {
              store().add({
                kind: "waiting",
                subject: subjectOf(rec.id),
                scope: `workspace/${rec.workspace}`,
                text: `${name}: ${TRUST_WAITING}`,
                msg: { key: "bell.m.trust", vars: { name } },
                link,
              });
            } catch {
              /* empty */
            }
            out.push({ kind: "waiting", ...who });
          } else if (!on && rec.trustAsked) {
            patch(rec.id, unask);
            dropItem(rec.id, "bell.m.trust");
            out.push({ kind: "answered", ...who });
          }
          continue;
        }
        if (rec.trustDeclined || rec.stoppedAt) {
          if (rec.trustAsked) {
            patch(rec.id, unask);
            dropItem(rec.id, "bell.m.trust");
          }
          continue;
        }
        let declined = Boolean(rec.trustAsked);
        if (!declined && s && !trustLooked.has(s.ref.id)) {
          trustLooked.add(s.ref.id);
          const written =
            rt.conversationExists && rec.resumeToken
              ? rt.conversationExists(rec.resumeToken, d.env)
              : true;
          if (!written && s.exitCode !== 0) {
            const said = plainTerminalText(
              (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8"),
            );
            declined = new RegExp(tp.match.source, tp.match.flags).test(said);
          }
        }
        if (!declined) continue;
        patch(rec.id, (r) => ({
          ...unask(r),
          trustDeclined: new Date().toISOString(),
        }));
        dropItem(rec.id, "bell.m.trust");
        try {
          store().add({
            kind: "waiting",
            subject: subjectOf(rec.id),
            scope: `workspace/${rec.workspace}`,
            text: `${name}: ${TRUST_DECLINED}`,
            msg: { key: "bell.m.trustDeclined", vars: { name } },
            link,
          });
        } catch {
          /* empty */
        }
        out.push({ kind: "declined", ...who });
      } catch {
        /* empty */
      }
    }
  } catch {
    /* empty */
  } finally {
    c?.close();
  }
  return out;
}

export async function serverAgentTrustPrompt(
  d: AgentsResolved,
): Promise<{ folder: string; sessionId: string; accept: string } | null> {
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  if (!rec || !isServerScope(rec.workspace) || rec.stoppedAt) return null;
  const tp = getRuntime(rec.runtime)?.trustPrompt;
  if (!tp) return null;
  const c = await d.connectExisting();
  if (!c) return null;
  try {
    const s = sessionOf(await c.list(), rec);
    if (!s || s.exited) return null;
    const out = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
    return trustPromptIn(out, tp)
      ? { folder: rec.cwd, sessionId: s.ref.id, accept: tp.accept }
      : null;
  } catch {
    return null;
  } finally {
    c.close();
  }
}

export async function answerServerAgentTrust(
  d: AgentsResolved,
): Promise<boolean> {
  const p = await serverAgentTrustPrompt(d);
  if (!p) return false;
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  const tp = rec ? getRuntime(rec.runtime)?.trustPrompt : undefined;
  if (!tp) return false;
  const c = await d.connectExisting();
  if (!c) return false;
  const screen = async () =>
    (await c.scrollback(p.sessionId, 16 * 1024)).toString("utf-8");
  const settleMs = () => new Promise((r) => setTimeout(r, TRUST_KEY_WAIT_MS));
  try {
    for (let i = 0; i < TRUST_MAX_MOVES; i++) {
      const key = trustAnswerKey(await screen(), tp);
      if (key === null) return false;
      if (key === "down") {
        c.write(p.sessionId, Buffer.from(tp.down!, "utf-8"));
        await settleMs();
        continue;
      }
      c.write(p.sessionId, Buffer.from(tp.accept, "utf-8"));
      await settleMs();
      return !trustPromptIn(await screen(), tp);
    }
    return false;
  } catch {
    return false;
  } finally {
    c.close();
  }
}

const TRUST_KEY_WAIT_MS = 250;
const TRUST_MAX_MOVES = 4;

export function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts?: { onDraft?: "wait" | "refuse"; recordId?: string },
): Promise<boolean>;
export function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts: {
    ready: () => Promise<boolean>;
    onDraft?: "wait" | "refuse";
    recordId?: string;
    deliveryId?: string;
  },
): Promise<boolean | "not-ready">;
export async function typeIntoAgent(
  d: AgentsResolved,
  id: string,
  text: string,
  opts?: {
    ready?: () => Promise<boolean>;
    onDraft?: "wait" | "refuse";
    recordId?: string;
    log?: (line: string) => void;
    deliveryId?: string;
  },
): Promise<boolean | "not-ready"> {
  const born = opts?.recordId ?? readRecord(d.stateDir(), id)?.recordId;
  const before = typing.get(id) ?? Promise.resolve();
  typingQueued.set(id, (typingQueued.get(id) ?? 0) + 1);
  const mine = before.then(async (): Promise<boolean | "not-ready"> => {
    for (;;) {
      if (opts?.ready && !(await opts.ready())) return "not-ready";
      const rec = readRecord(d.stateDir(), id);
      if (!rec || rec.recordId !== born) return false;
      const sid = rec.session.id;
      if (draftPending(sid)) {
        draftHeld.add(id);
        if (opts?.onDraft === "refuse") return false;
        if (!(await draftCleared(d, rec))) return false;
        continue;
      }
      if (opts?.deliveryId && takePressedThrough(sid, opts.deliveryId))
        return true;
      let heldByDraft = false;
      const replaced = () => readRecord(d.stateDir(), id)?.recordId !== born;
      const lenient = promptFallback(id);
      if (lenient)
        opts?.log?.(
          `typing into ${id} without a recognised prompt: reason=prompt_fallback`,
        );
      const sent = await sendFirstInstruction(d, sid, rec.runtime, text, {
        quietMs: 1500,
        maxMs: 10_000,
        lenient,
        held: () => (heldByDraft = draftPending(sid)) || replaced(),
        ...(opts?.deliveryId ? { deliveryId: opts.deliveryId } : {}),
      });
      if (!heldByDraft) {
        if (sent) draftHeld.delete(id);
        return sent;
      }
      draftHeld.add(id);
      if (opts?.onDraft === "refuse") return false;
    }
  });
  const done = mine.then(
    () => undefined,
    () => undefined,
  );
  typing.set(id, done);
  void done.then(() => {
    const n = (typingQueued.get(id) ?? 1) - 1;
    if (n > 0) typingQueued.set(id, n);
    else typingQueued.delete(id);
    if (typing.get(id) === done) typing.delete(id);
  });
  return mine;
}
const typing = new Map<string, Promise<void>>();
const typingQueued = new Map<string, number>();

export interface PlainStarted {
  info: SessionInfo;
}

export async function startPlainSession(
  d: AgentsResolved,
  ws: string,
  opts: { cwd?: string; replaces?: string; operator?: boolean } = {},
): Promise<PlainStarted> {
  checkWorkspaceName("sessions start", ws);
  if (!d.workspaceExists(ws))
    throw usage(`project "${ws}" does not exist`, 404);
  if (opts.cwd !== undefined) {
    if (!path.isAbsolute(opts.cwd))
      throw usage(`cwd must be an absolute path: ${opts.cwd}`);
    if (!fs.statSync(opts.cwd, { throwIfNoEntry: false })?.isDirectory())
      throw usage(`cwd ${opts.cwd} is not a folder`);
  }
  const dir = opts.cwd ?? d.workspaceDir(ws);
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory())
    throw refused(`project ${ws}'s directory ${dir} does not exist`);
  ptyOrRefuse(d);
  const sh = d.env.SHELL;
  let shell = "/bin/sh";
  if (sh && path.isAbsolute(sh))
    try {
      fs.accessSync(sh, fs.constants.X_OK);
      shell = sh;
    } catch {
      /* empty */
    }
  const { plainSessionEnv } = await import("../sessions/sessions-command.js");
  return withClient(d, async (c) => {
    const names = new Set((await c.list()).map((s) => s.name));
    let n = 1;
    let name = sessionName(d.dist, ws, "shell");
    while (names.has(name)) name = sessionName(d.dist, ws, `shell-${++n}`);
    const info = await c
      .start(
        {
          name,
          cwd: dir,
          argv: opts.operator ? operatorStubArgv() : [shell, "-l"],
          env: opts.operator ? operatorStubEnv() : plainSessionEnv(d.env),
          cols: 80,
          rows: 24,
        },
        { limit: d.maxSessions(), pool: "sessions" },
      )
      .catch((e: unknown) => {
        if (e instanceof HostError && e.code === "cap")
          throw new AgentError(e.message, {
            status: 429,
            code: "cap",
            hints: ["Stop a session first, or raise sessions.max_concurrent."],
          });
        throw e;
      });
    if (opts.replaces) {
      const old = (await c.list()).find((s) => s.ref.id === opts.replaces);
      const agents = listRecords(d.stateDir());
      if (
        old?.exited &&
        old.name.startsWith(`${d.dist}-${ws}:`) &&
        !agents.some((r) => r.session.id === old.ref.id)
      )
        await c.forget(old.ref.id).catch(() => {});
    }
    return { info };
  });
}
