import { asNum, asStr } from "./check-tally.js";
import type { BadRun, Call, Watch } from "./watch-types.js";

const RUN_OK = new Set(["success", "skipped", "neutral"]);

export function unsuccessful(runs: Record<string, unknown>[]): BadRun[] {
  const out: BadRun[] = [];
  for (const r of runs) {
    const conclusion = asStr(r.conclusion);
    const id = asNum(r.id);
    if (asStr(r.status) !== "completed" || !conclusion || id === undefined)
      continue;
    if (RUN_OK.has(conclusion)) continue;
    out.push({ name: asStr(r.name) || `run ${id}`, id, conclusion });
  }
  return out;
}

export function startRead(w: Watch, byHead: boolean): boolean {
  const was = !!w.runsDue;
  if (byHead && w.kind === "pr") {
    w.runsRead = w.head;
    w.runsDue = undefined;
  }
  return was;
}

export function endRead(w: Watch, was: boolean): boolean {
  if (!was) return false;
  w.phase = "ready";
  w.badRuns = [];
  return true;
}

export function noteRuns(
  w: Watch,
  mine: Record<string, unknown>[],
  whole: boolean,
  byHead = whole,
): void {
  const fresh = unsuccessful(mine);
  const seen = new Set(mine.map((r) => asNum(r.id)));
  w.badRuns = byHead
    ? fresh
    : [...(w.badRuns ?? []).filter((b) => !seen.has(b.id)), ...fresh];
  const settled = mine.every((r) => asStr(r.status) === "completed");
  const known = byHead || (w.badRuns ?? []).every((b) => seen.has(b.id));
  w.runsRead = whole && settled && known ? w.head : undefined;
}

export function owesRuns(w: Watch): boolean {
  if (w.kind !== "pr" || w.runsRead === w.head) return false;
  w.runsDue = true;
  w.phase = "running";
  w.note = "Den reads the workflow runs on the head before it reports.";
  return true;
}

export class RunsRound {
  private asked = new Set<Watch>();
  private back = new Set<Watch>();

  next(
    ws: Watch[],
    checksPath: (w: Watch) => string,
    page: number,
  ): Call | null {
    const owed = ws.find(
      (w) => w.kind === "pr" && w.runsDue && !this.asked.has(w),
    );
    if (owed) {
      this.asked.add(owed);
      return {
        path: `repos/${owed.repo}/actions/runs?head_sha=${owed.head}&per_page=${page}`,
        kind: "headRuns",
        head: owed.head!,
      };
    }
    const again = ws.find(
      (w) => this.asked.has(w) && w.phase === "ready" && !this.back.has(w),
    );
    if (!again) return null;
    this.back.add(again);
    return { path: checksPath(again), kind: "checks", head: again.head! };
  }
}
