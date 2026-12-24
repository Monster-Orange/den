import type { Resolved } from "../sessions/sessions-command.js";
import type { SessionInfo } from "../sessions/types.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import {
  dialogKindOnScreen,
  dialogLine,
  screenText,
  typingCheck,
} from "../shared/agents/trust-prompt.js";
import { readRecord, type AgentRecord } from "../shared/agents/records.js";

const RULE = /^[ \t]*[╭╰]?[─━═]{8,}[╮╯]?[ \t]*$/u;
const TOP = /^[ \t]*╭?[─━═]{8,}(?: [^─━═]+ [─━═]+)?╮?[ \t]*$/u;
const MARK = /^[ \t]*(?:│[ \t]*)?[>❯](?![\t\p{Zs}]*\d+[.)])(?:[\t\p{Zs}]|│|$)/u;
const ASKS = /\[y\/n\]|\(y\/n\)|password|passphrase|[?:][ \t]*$/iu;
const FOOTER_LINES = 3;

function inTheInputBox(out: string): boolean {
  const lines = screenText(out).split("\n");
  let at = lines.length - 1;
  while (
    at >= 0 &&
    !(
      MARK.test(lines[at]!) &&
      TOP.test(lines[at - 1] ?? "") &&
      RULE.test(lines[at + 1] ?? "")
    )
  )
    at--;
  if (at < 0) return false;
  const footer = lines.slice(at + 2).filter((l) => l.trim());
  return (
    footer.length <= FOOTER_LINES &&
    !footer.some((l) => ASKS.test(l) || MARK.test(l))
  );
}

export const isClaudeRuntime = (runtime: string | undefined): boolean =>
  (runtime || "den-claude") === "den-claude";

export function atInputPrompt(out: string, runtime: string): boolean {
  try {
    const rt = getRuntime(runtime);
    return (
      isClaudeRuntime(runtime) &&
      !!rt?.inputPrompt &&
      typingCheck(out, rt) === "ok" &&
      dialogLine(out, rt) === null &&
      inTheInputBox(out)
    );
  } catch {
    return false;
  }
}

type ScreenDeps = Pick<Resolved, "stateDir" | "connectExisting">;

const sessionOf = (sessions: SessionInfo[], rec: AgentRecord) =>
  sessions.find((s) => s.ref.id === rec.session.id);

export async function agentDialogKind(
  d: ScreenDeps,
  id: string,
): Promise<"trust" | "permission" | null> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || rec.stoppedAt) return null;
  try {
    const c = await d.connectExisting();
    if (!c) return null;
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return null;
      const out = (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8");
      return dialogKindOnScreen(out, getRuntime(rec.runtime));
    } finally {
      c.close();
    }
  } catch {
    return null;
  }
}

export async function agentScreenShowsDialog(
  d: ScreenDeps,
  id: string,
): Promise<boolean> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || rec.stoppedAt) return false;
  try {
    const c = await d.connectExisting();
    if (!c) return false;
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return false;
      const out = (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8");
      return typingCheck(out, getRuntime(rec.runtime)) === "dialog";
    } finally {
      c.close();
    }
  } catch {
    return false;
  }
}

export type ScreenReadiness = "ready" | "dialog" | "starting";

export function screenReadiness(out: string, runtime: string): ScreenReadiness {
  if (typingCheck(out, getRuntime(runtime)) === "dialog") return "dialog";
  if (!isClaudeRuntime(runtime)) return "ready";
  return atInputPrompt(out, runtime) ? "ready" : "starting";
}

export async function agentReadiness(
  d: ScreenDeps,
  id: string,
): Promise<ScreenReadiness> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || rec.stoppedAt) return "ready";
  try {
    const c = await d.connectExisting();
    if (!c) return "ready";
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return "ready";
      const out = (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8");
      return screenReadiness(out, rec.runtime);
    } finally {
      c.close();
    }
  } catch {
    return "ready";
  }
}

export async function agentOnPrompt(
  d: ScreenDeps,
  id: string,
): Promise<boolean> {
  const rec = readRecord(d.stateDir(), id);
  if (!rec || rec.stoppedAt) return false;
  try {
    const c = await d.connectExisting();
    if (!c) return false;
    try {
      const s = sessionOf(await c.list(), rec);
      if (!s || s.exited) return false;
      const out = (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8");
      const rt = getRuntime(rec.runtime);
      return (
        dialogKindOnScreen(out, rt) !== null || dialogLine(out, rt) !== null
      );
    } finally {
      c.close();
    }
  } catch {
    return false;
  }
}
