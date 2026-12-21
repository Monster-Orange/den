import type { AgentsResolved } from "./deps-cli.js";
import { readRecord } from "../shared/agents/records.js";
import {
  isServerScope,
  SERVER_AGENT_ID,
} from "../shared/agents/server-agent.js";
import { sessionOf } from "./start-cli.js";

export async function serverAgentScreen(
  d: AgentsResolved,
): Promise<string | null> {
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  if (!rec || !isServerScope(rec.workspace)) return null;
  const c = await d.connectExisting();
  if (!c) return null;
  try {
    const s = sessionOf(await c.list(), rec);
    if (!s) return null;
    return (await c.scrollback(s.ref.id, 16 * 1024)).toString("utf-8");
  } finally {
    c.close();
  }
}
