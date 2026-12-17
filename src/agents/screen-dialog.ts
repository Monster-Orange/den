import type { Resolved } from "../sessions/sessions-command.js";
import type { SessionInfo } from "../sessions/types.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { promptOnScreen, typingCheck } from "../shared/agents/trust-prompt.js";
import { readRecord, type AgentRecord } from "../shared/agents/records.js";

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
      const out = (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
      const rt = getRuntime(rec.runtime);
      if (promptOnScreen(out, rt?.trustPrompt)) return "trust";
      if (promptOnScreen(out, rt?.permissionPrompt)) return "permission";
      return null;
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
