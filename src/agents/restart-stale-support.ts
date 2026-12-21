type Who = { id: string; workspace: string };

interface Plan extends Who {
  state: string;
  job?: { command: string; minutes: number };
}

interface Outcome {
  outcome: string;
  job?: { command: string; minutes: number };
  minutes?: number;
  error?: string;
}

export function alreadyQueued(
  all: readonly Who[],
  mine: readonly Who[],
  live: { rowOf(ws: string, id: string): { state: string } | undefined },
  operator: boolean,
): { id: string; workspace: string; state: string }[] {
  const held = new Set(mine.map((a) => `${a.workspace}/${a.id}`));
  return (
    operator ? [] : all.filter((a) => !held.has(`${a.workspace}/${a.id}`))
  ).map((a) => ({
    id: a.id,
    workspace: a.workspace,
    state: live.rowOf(a.workspace, a.id)?.state ?? "now",
  }));
}

export function staleWhat(
  base: string,
  list: readonly Who[],
  already: readonly Who[],
): string {
  const names = (xs: readonly Who[]) =>
    xs.map((a) => `${a.id} (${a.workspace})`).join(", ");
  const now = `${base}: ${names(list) || (already.length ? "" : "none")}`;
  return already.length
    ? `${list.length ? `${now}; ` : now}already queued: ${names(already)}`
    : now;
}

export function outcomeReason(o: Outcome): string {
  return o.outcome === "job"
    ? `a background job is still running (${o.job?.command ?? "?"}, ${o.job?.minutes ?? 0} min)`
    : o.outcome === "timedOut"
      ? `still working after ${o.minutes ?? 0} min; not restarted`
      : (o.error ?? "not restarted");
}

export interface SkippedAudit {
  id: string;
  workspace: string;
  detail: string;
  reason: string;
}

export function skippedAudit(
  plan: readonly Plan[],
  why = "for the update's tools",
): SkippedAudit[] {
  return plan
    .filter((p) => p.state === "job" || p.state === "unknown")
    .map((p) => ({
      id: p.id,
      workspace: p.workspace,
      detail: `restart ${p.id} in ${p.workspace} (at its next idle), same conversation, ${why}`,
      reason:
        p.state === "job"
          ? `waits for the person: a background job is running (${p.job?.command ?? "?"}, ${p.job?.minutes ?? 0} min)`
          : "waits for the person: Den can't tell when its turn ends",
    }));
}

export function auditSkipped(
  plan: readonly Plan[],
  why: string,
  audit: (detail: string, reason: string) => void,
): void {
  for (const k of skippedAudit(plan, why)) audit(k.detail, k.reason);
}
