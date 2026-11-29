import type * as fs from "fs";

export const MTIME_TICK_MS = 2_000;

export function statSettled(
  st: Pick<fs.Stats, "mtimeMs"> & Partial<Pick<fs.Stats, "ctimeMs">>,
  readAt: number,
): boolean {
  return Math.max(st.mtimeMs, st.ctimeMs ?? 0) < readAt - MTIME_TICK_MS;
}
