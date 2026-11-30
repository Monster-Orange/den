import * as fs from "fs";

export const POLL_LIMIT = 600;
export const POLL_WINDOW_MS = 60 * 60 * 1000;
export const TAIL_BYTES = 8 * 1024 * 1024;

export function readTailLines(
  file: string,
  max: number = TAIL_BYTES,
): string[] {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, max);
    const buf = Buffer.alloc(len);
    let got = 0;
    while (got < len) {
      const n = fs.readSync(fd, buf, got, len - got, size - len + got);
      if (n <= 0) break;
      got += n;
    }
    const lines = buf.subarray(0, got).toString("utf-8").split("\n");
    if (len < size) lines.shift();
    return lines.filter((l) => l.trim());
  } catch {
    return [];
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

export interface PollingLoop {
  command: string;
  where: string;
  calls: number;
  from: string;
  to: string;
}

const iso = (ms: number): string =>
  new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");

export function findPollingLoops(
  lines: string[],
  limit: number = POLL_LIMIT,
  windowMs: number = POLL_WINDOW_MS,
): PollingLoop[] {
  const byKey = new Map<
    string,
    { command: string; where: string; times: number[] }
  >();
  for (const line of lines) {
    let o: Record<string, unknown>;
    try {
      o = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!o || typeof o !== "object") continue;
    const command = typeof o.command === "string" ? o.command : "";
    const t = typeof o.ts === "string" ? Date.parse(o.ts) : NaN;
    if (!command || Number.isNaN(t)) continue;
    const where =
      typeof o.cwd === "string" && o.cwd
        ? o.cwd
        : `repo ${typeof o.repo === "string" && o.repo ? o.repo : "?"}`;
    const key = `${command}\u0000${where}`;
    let e = byKey.get(key);
    if (!e) byKey.set(key, (e = { command, where, times: [] }));
    e.times.push(t);
  }
  const out: PollingLoop[] = [];
  for (const { command, where, times } of byKey.values()) {
    if (times.length <= limit) continue;
    times.sort((a, b) => a - b);
    let best = 0;
    let bi = 0;
    let bj = 0;
    for (let i = 0, j = 0; j < times.length; j++) {
      while (times[j] - times[i] >= windowMs) i++;
      if (j - i + 1 > best) {
        best = j - i + 1;
        bi = i;
        bj = j;
      }
    }
    if (best > limit)
      out.push({
        command,
        where,
        calls: best,
        from: iso(times[bi]),
        to: iso(times[bj]),
      });
  }
  return out.sort((a, b) => b.calls - a.calls);
}

export function pollingWarning(p: PollingLoop): string {
  return `looks like a polling loop: ${p.command} in ${p.where}, ${p.calls} calls in an hour (${p.from}–${p.to})`;
}

export function pollingWarnings(
  file: string,
  max: number = TAIL_BYTES,
): string[] {
  return findPollingLoops(readTailLines(file, max)).map(pollingWarning);
}
