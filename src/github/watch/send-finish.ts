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
  deliveredAt?: number;
  undeliveredWhy?: string;
}

export async function sendFinish(
  w: FinishedWatch,
  relay: (dv: Delivery) => Promise<boolean>,
  now: number,
  log?: (line: string) => void,
): Promise<boolean> {
  if (w.phase !== "done" || w.delivered || !w.text) return false;
  let ok = false;
  let why = "not_accepted";
  try {
    ok = await relay(
      embedDelivery({
        id: `github-watch-${w.id}${(w.attempt ?? 1) > 1 ? `-a${w.attempt}` : ""}`,
        agent: w.agent,
        project: w.project,
        origin: "Den GitHub watch",
        text: w.text,
        at: w.doneAt ?? now,
      }),
    );
  } catch (e) {
    why = `send_failed: ${String((e as Error)?.message ?? e).slice(0, 80)}`;
  }
  if (ok) {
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
