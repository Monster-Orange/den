import type { HostClient } from "../sessions/client.js";
import type { SessionInfo } from "../sessions/types.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import {
  dialogLine,
  plainTerminalText,
  trustPromptIn,
  type TypingScreen,
} from "../shared/agents/trust-prompt.js";

export function trustMenuShown(
  screen: string,
  rt: TypingScreen | undefined,
): boolean {
  return (
    trustPromptIn(screen, rt?.trustPrompt) && dialogLine(screen, rt) !== null
  );
}

export async function endedOnNo(
  c: HostClient,
  rec: AgentRecord,
  s: SessionInfo,
  env: NodeJS.ProcessEnv,
): Promise<boolean> {
  const rt = getRuntime(rec.runtime);
  const tp = rt?.trustPrompt;
  if (!tp || s.exitCode === 0) return false;
  const written =
    rt.conversationExists && rec.resumeToken
      ? rt.conversationExists(rec.resumeToken, env)
      : true;
  const out = (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8");
  if (written) return trustMenuShown(out, rt);
  const said = plainTerminalText(out);
  return new RegExp(tp.match.source, tp.match.flags).test(said);
}
