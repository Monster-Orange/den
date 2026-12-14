import { installOf, overrunBell, queueMinOf, type GateEntry } from "./rules.js";
import { GatePriorityRefused, type GateStore } from "./store.js";

export class GateOverrunRefused extends GatePriorityRefused {
  readonly code = "gate-overrun-held";
  constructor(
    readonly slot: string,
    message: string,
  ) {
    super(message);
  }
}

function words(e: GateEntry, now: number): string {
  const held = Math.round((now - Date.parse(e.grantedAt!)) / 60_000);
  const cmd = e.cmd ? `, ${e.cmd}` : "";
  const end = e.group
    ? `stop its command (kill -TERM -- -${e.group}), which gives the slot back`
    : `gate_slot_release ${e.id}`;
  return `not queued: your ${e.kind} slot ${e.id} ("${e.label}"${cmd}) has held ${held} min against ${queueMinOf(e)} expected, and a new ask would wait behind it. End it first: ${end}`;
}

export function askUnlessOverrun(
  store: GateStore,
  o: Parameters<GateStore["ask"]>[0],
): GateEntry {
  if (o.actor) {
    const settings = store.settings();
    const held = store
      .list()
      .find(
        (e) =>
          e.actor === o.actor &&
          installOf(e) === installOf(o) &&
          !e.remote &&
          overrunBell(e, settings, store.clock()),
      );
    if (held) throw new GateOverrunRefused(held.id, words(held, store.clock()));
  }
  return store.ask(o);
}
