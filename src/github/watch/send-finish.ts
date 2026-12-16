import { embedDelivery, type Delivery } from "../../hub-link/hub-delivery.js";

interface FinishedWatch {
  id: string;
  agent: string;
  project: string;
  phase: string;
  attempt?: number;
  doneAt?: number;
  text?: string;
  delivered?: boolean;
  taken?: boolean;
  deliveredAt?: number;
  undeliveredWhy?: string;
}

export function needsTelling(w: FinishedWatch): boolean {
  return w.phase === "done" && !w.delivered && !!w.text;
}

export async function sendFinish(
  w: FinishedWatch,
  relay: (dv: Delivery) => Promise<boolean>,
  now: number,
  log?: (line: string) => void,
  landed?: (id: string) => boolean,
): Promise<boolean> {
  if (!needsTelling(w) || !w.text) return false;
  const dv = embedDelivery({
    id: `github-watch-${w.id}${(w.attempt ?? 1) > 1 ? `-a${w.attempt}` : ""}`,
    agent: w.agent,
    project: w.project,
    origin: "Den GitHub watch",
    text: w.text,
    at: w.doneAt ?? now,
  });
  const attempt = w.attempt;
  let ok = w.taken === true;
  let why = "not_accepted";
  let told = false;
  if (!ok) {
    try {
      ok = await relay(dv);
    } catch (e) {
      why = `send_failed: ${String((e as Error)?.message ?? e).slice(0, 80)}`;
    }
    if (w.attempt !== attempt || w.phase !== "done") return false;
    if (ok) {
      w.taken = true;
      told = true;
    }
  }
  if (ok) {
    if (landed && !landed(dv.id)) return told;
    w.delivered = true;
    w.deliveredAt = now;
    w.undeliveredWhy = undefined;
    log?.(`github watch ${w.id} ended: delivered`);
    return true;
  }
  if (w.undeliveredWhy === why) return false;
  w.undeliveredWhy = why;
  log?.(`github watch ${w.id} ended: undelivered (${why})`);
  return true;
}
