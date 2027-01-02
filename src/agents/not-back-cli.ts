import type { AgentsResolved } from "./deps-cli.js";
import { readRecord, writeRecord } from "../shared/agents/records.js";
import { NotificationStore } from "../notifications/notifications.js";

export function noteNotBackAfterHostRestart(
  d: AgentsResolved,
  id: string,
  why: string,
): void {
  const rec = readRecord(d.stateDir(), id);
  if (!rec) return;
  const now = new Date().toISOString();
  const said = `the terminal host restarted; ${why}`;
  writeRecord(d.stateDir(), {
    ...rec,
    restartFailed: { at: now, why: said },
    interruptedAt: rec.interruptedAt ?? now,
  });
  const name = rec.displayName || rec.persona || id;
  try {
    new NotificationStore(d.stateDir()).add({
      kind: "waiting",
      subject: `agent:${id}`,
      scope: `workspace/${rec.workspace}`,
      text: `${name} didn't come back after a restart: ${said}`,
      msg: { key: "bell.m.restartFailed", vars: { name, why: said } },
      link: `/agents?ws=${encodeURIComponent(rec.workspace)}`,
    });
  } catch {
    /* empty */
  }
}

export function noteNotBack(
  d: AgentsResolved,
  failed: readonly { agent: string; why: string }[],
  log: (line: string) => void,
): void {
  for (const f of failed)
    try {
      noteNotBackAfterHostRestart(d, f.agent, f.why);
    } catch (e) {
      log(`  ⚠ agent ${f.agent}: ${(e as Error).message}`);
    }
}
