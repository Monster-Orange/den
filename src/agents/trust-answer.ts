import type { HostClient } from "../sessions/client.js";
import type { SessionInfo } from "../sessions/types.js";
import type { AgentRecord } from "../shared/agents/records.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { plainTerminalText } from "../shared/agents/trust-prompt.js";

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
  if (written) return false;
  const said = plainTerminalText(
    (await c.scrollback(s.ref.id, 64 * 1024)).toString("utf-8"),
  );
  return new RegExp(tp.match.source, tp.match.flags).test(said);
}
