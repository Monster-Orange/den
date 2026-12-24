import type { HostClient } from "../sessions/client.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { inputLineBlank } from "../shared/agents/trust-prompt.js";
import {
  clearDraft,
  clearDraftSeenEmpty,
  draftPending,
} from "../shared/agents/draft-input.js";
import type { AgentRecord } from "../shared/agents/records.js";

const DRAFT_LOOK_MS = 500;
const DRAFT_LOOK_SLOW_MS = 2000;

export async function draftCleared(
  d: { connectExisting(): Promise<HostClient | null> },
  rec: AgentRecord,
): Promise<boolean> {
  const sid = rec.session.id;
  const began = Date.now();
  for (;;) {
    if (!draftPending(sid)) return true;
    try {
      const c = await d.connectExisting();
      if (!c) return (clearDraft(sid), false);
      try {
        const s = (await c.list()).find((x) => x.ref.id === sid);
        if (!s || s.exited) return (clearDraft(sid), false);
        const readAt = Date.now();
        const out = (await c.scrollback(sid, 64 * 1024)).toString("utf-8");
        if (
          inputLineBlank(out, getRuntime(rec.runtime)) &&
          clearDraftSeenEmpty(sid, readAt)
        )
          return true;
      } finally {
        c.close();
      }
    } catch {
      /* empty */
    }
    const wait =
      Date.now() - began > 60_000 ? DRAFT_LOOK_SLOW_MS : DRAFT_LOOK_MS;
    await new Promise((r) => setTimeout(r, wait));
  }
}
