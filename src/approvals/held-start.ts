import { listRecords } from "../shared/agents/records.js";

export interface HeldStart {
  action: string;
  args: Readonly<Record<string, unknown>>;
  before?: readonly string[];
  state: string;
  result?: unknown;
  decidedAt?: number;
}

export function agentsThereAtAsk(
  stateDir: string,
  action: string,
): string[] | undefined {
  return action === "agent_create"
    ? listRecords(stateDir).map((r) => r.id)
    : undefined;
}

export function startedAnotherWay(stateDir: string, a: HeldStart) {
  if (a.action !== "agent_create" || !a.before) return null;
  const before = new Set(a.before);
  const { project, persona, name } = a.args;
  const rec = listRecords(stateDir).find(
    (r) =>
      !before.has(r.id) &&
      r.workspace === project &&
      r.persona === persona &&
      (typeof name === "string"
        ? r.displayName === name || r.id === name
        : !r.displayNameAt),
  );
  return rec
    ? { ok: true, already: "started", id: rec.id, project: rec.workspace }
    : null;
}

export function markDone<A extends HeldStart>(
  a: A,
  check: ((a: A) => unknown) | undefined,
  at: () => number,
): boolean {
  let result: unknown;
  try {
    result = check?.(a);
  } catch {
    return false;
  }
  if (!result) return false;
  a.state = "done";
  a.result = result;
  a.decidedAt = at();
  return true;
}
