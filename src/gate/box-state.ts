import type { BoxProbe, BoxState } from "./boxes.js";

export type SavedBoxState = BoxState & { free_mem_mb?: number };

export function boxStateOf(
  r: Awaited<ReturnType<BoxProbe>>,
  at: string,
): SavedBoxState {
  return {
    state: r.state,
    ...(r.reason ? { reason: r.reason.slice(0, 200) } : {}),
    ...(r.state === "low" && r.freeMemMb !== undefined
      ? { free_mem_mb: Math.floor(r.freeMemMb) }
      : {}),
    at,
  };
}
