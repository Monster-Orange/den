import { cleanBody } from "../../hub-link/hub-delivery.js";
import { asNum, asStr, isObj, QUEUED } from "./check-tally.js";
import type { Watch } from "./watch-types.js";

export const plain = (v: string, max: number): string =>
  cleanBody(v).replace(/\s+/g, " ").trim().slice(0, max);

export function applyResolve(w: Watch, body: unknown, now: number): void {
  if (!isObj(body)) return;
  if (w.kind === "pr") {
    const sha = isObj(body.head) ? asStr(body.head.sha) : "";
    if (/^[0-9a-f]{7,64}$/i.test(sha)) w.head = sha;
    w.note = w.head
      ? `Watching the checks on head ${w.head.slice(0, 7)}.`
      : w.note;
    return;
  }
  const sha = asStr(body.head_sha);
  if (/^[0-9a-f]{7,64}$/i.test(sha)) w.head = sha;
  w.suite = asNum(body.check_suite_id) ?? w.suite;
  const st = asStr(body.status);
  const attempt = asNum(body.run_attempt) ?? 1;
  if (w.phase === "done") {
    if (w.attempt === undefined) {
      w.attempt = attempt;
      return;
    }
    if (attempt <= w.attempt) return;
    w.delivered = false;
    w.taken = false;
    w.text = undefined;
    w.doneAt = undefined;
    w.checks = undefined;
    w.failed = undefined;
    w.print = "";
    w.startedAt = now;
    w.progressAt = now;
  }
  w.attempt = attempt;
  w.conclusion = asStr(body.conclusion) || undefined;
  w.title = plain(asStr(body.display_title), 120) || undefined;
  w.branch = plain(asStr(body.head_branch), 120) || undefined;
  w.phase = st === "completed" ? "ready" : "running";
  w.allQueued = QUEUED.has(st);
  w.note = `The run is ${st || "known"}${attempt > 1 ? ` (attempt ${attempt})` : ""}.`;
}
