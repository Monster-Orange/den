import { installOf, type GateEntry } from "./rules.js";
import type { GateStore } from "./store.js";
import { keepOutputMarks, lastOutput } from "./slot-output.js";

export const GIVEN_BACK_CODE = "holder-stopped-overrun";
export const GIVEN_BACK_WORDS = "ended by Den: holder stopped, run overran";

export interface GivenBack {
  id: string;
  kind: GateEntry["kind"];
  label: string;
  agent: string;
  project: string;
  heldMin: number;
  estimateMin: number;
}

export interface GiveBackDeps {
  install: string;
  now: number;
  projectOf: (agent: string) => string | null;
  holderIdle: (agent: string) => Promise<boolean>;
}

const MIN = 60_000;

function stuck(store: GateStore, e: GateEntry, now: number): boolean {
  if (!e.grantedAt || e.remote || !e.actor?.startsWith("agent:")) return false;
  const held = now - Date.parse(e.grantedAt);
  if (held <= 2 * e.estimateMin * (e.boxTimeScale ?? 1) * MIN) return false;
  if (e.mcp && !e.runPid) return true;
  const last = lastOutput(store.dir, e.id);
  if (last === null) return false;
  return now - last >= store.settings().holderSilentMinutes * MIN;
}

export async function giveBackStuck(
  store: GateStore,
  d: GiveBackDeps,
): Promise<GivenBack[]> {
  const entries = store.peekAll();
  keepOutputMarks(
    store.dir,
    entries.map((e) => e.id),
  );
  const out: GivenBack[] = [];
  for (const e of entries) {
    if (!stuck(store, e, d.now)) continue;
    if (installOf(e) !== d.install) continue;
    const agent = e.actor!.slice("agent:".length);
    const project = d.projectOf(agent);
    if (!project || !(await d.holderIdle(agent))) continue;
    if (!store.endEarly(e.id, `Den (${GIVEN_BACK_WORDS})`)) continue;
    store.reap(e, "ended");
    out.push({
      id: e.id,
      kind: e.kind,
      label: e.label,
      agent,
      project,
      heldMin: (d.now - Date.parse(e.grantedAt!)) / MIN,
      estimateMin: e.estimateMin,
    });
  }
  return out;
}
