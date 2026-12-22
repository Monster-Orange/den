import { inWorkspace } from "../sessions/names.js";
import type { SessionInfo } from "../sessions/types.js";
import { listRecords } from "../shared/agents/records.js";
import type { AgentsResolved } from "./deps-cli.js";
import { noteEnded, rowState } from "./rows-cli.js";

export async function runningAgentIds(
  d: AgentsResolved,
  ws: string,
): Promise<Set<string>> {
  const c = await d.connectExisting();
  let all: SessionInfo[] = [];
  try {
    all = c ? await c.list() : [];
  } finally {
    c?.close();
  }
  const mine = all.filter((s) => inWorkspace(s, d.dist, ws));
  const records = listRecords(d.stateDir()).filter((r) => r.workspace === ws);
  noteEnded(d.stateDir(), mine, records, d.sessionTmpBase);
  const bySession = new Map(records.map((r) => [r.session.id, r]));
  const out = new Set<string>();
  for (const s of mine) {
    const rec = bySession.get(s.ref.id);
    if (rec && rowState(rec, s) === "running") out.add(rec.id);
  }
  return out;
}
