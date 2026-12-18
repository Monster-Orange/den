import type { OnboardCheck } from "./doctor-onboard.js";
import { placeUrl } from "../edge/web-url.js";
import type { Throwaway } from "../gate/ephemeral.js";

export function throwawayLines(
  list: Throwaway[] | null,
  live: Set<string>,
  tag?: string,
  liveCheckouts: Set<string> = new Set(),
  sweep = true,
): { lines: string[]; check: OnboardCheck } {
  const id = "gate_throwaway_containers";
  const off = sweep
    ? ""
    : "the sweep is off (gate.throwaway_sweep 0), so Den removes none; ";
  if (list === null)
    return {
      lines: [],
      check: {
        id,
        status: "ok",
        detail: `${off}docker didn't answer: throwaway containers not checked`,
      },
    };
  const mine = (b: Throwaway) => !tag || !b.store || b.store === tag;
  const kept = list.filter((b) => b.mode === "stop");
  const removable = list.filter((b) => b.mode !== "stop");
  const left = removable.filter((b) => b.run && mine(b) && !live.has(b.run));
  const loose = removable.filter((b) => !b.run);
  const stopped = kept.filter((b) => b.state !== "running");
  const idle = kept.filter(
    (b) =>
      b.state === "running" &&
      b.checkout &&
      mine(b) &&
      !liveCheckouts.has(b.checkout),
  );
  const keptNote = stopped.length ? `; ${stopped.length} kept (stopped)` : "";
  const lines = [
    ...idle.map(
      (b) =>
        `  · ${b.id} ${b.image}: kept, running with no gate run from its checkout (stopped by the sweeper if a run left it; left alone if started since)`,
    ),
    ...left.map(
      (b) => `  ⚠ ${b.id} ${b.image}: its gate run ${b.run} has ended`,
    ),
    ...loose.map(
      (b) =>
        `  · ${b.id} ${b.image}: no gate run${b.created ? ` (created ${b.created})` : ""}; remove it by hand when its test is done`,
    ),
  ];
  if (left.length)
    return {
      lines,
      check: {
        id,
        status: "warn",
        detail: `${off}${left.length} left over from ended gate runs${keptNote}`,
        fix: sweep
          ? "start Den (it removes left-over ones and stops idle kept ones within minutes), or docker rm -f the left-over ids and docker stop the kept ones"
          : `turn the sweep on (gate settings --throwaway-sweep 1, or gate.throwaway_sweep in Settings, ${placeUrl("/settings#server.gate_throwaway_sweep")}), or docker rm -f the left-over ids and docker stop the kept ones`,
      },
    };
  return {
    lines,
    check: {
      id,
      status: "ok",
      detail:
        off +
        (idle.length
          ? `${idle.length} kept and running outside a gate run; `
          : "") +
        (loose.length
          ? `none left over from gate runs; ${loose.length} started outside one`
          : "none left over") +
        keptNote,
    },
  };
}
