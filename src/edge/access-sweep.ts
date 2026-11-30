import * as fs from "fs";
import * as path from "path";
import { product } from "../shared/product.js";
import { maskAccessLine, type AccessLogConfig } from "./access-log.js";

export const RAW_STALE_MS = 10_000;
export const RAW_MAX_BYTES = 16 * 1024;

export function accessPaths(stateDir: string): {
  dir: string;
  raw: string;
  log: string;
} {
  const dir = path.join(stateDir, "access");
  return {
    dir,
    raw: path.join(dir, "access.json"),
    log: path.join(stateDir, "edge-access.log"),
  };
}

export function prepareAccessRaw(stateDir: string): void {
  const p = accessPaths(stateDir);
  fs.mkdirSync(p.dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(p.dir, 0o700);
  fs.closeSync(fs.openSync(p.raw, "a", 0o600));
  fs.chmodSync(p.raw, 0o600);
}

function appendKept(file: string, text: string, maxMb: number): void {
  try {
    if (fs.statSync(file).size + text.length > maxMb * 1024 * 1024)
      fs.renameSync(file, `${file}.1`);
  } catch {
    /* empty */
  }
  const fd = fs.openSync(file, "a", 0o600);
  try {
    fs.fchmodSync(fd, 0o600);
    fs.writeSync(fd, text);
  } finally {
    fs.closeSync(fd);
  }
}

const lastCut = new Map<string, number>();
function dataStart(fd: number, size: number, hint = 0): number {
  const one = Buffer.alloc(1);
  const at = (i: number) => (fs.readSync(fd, one, 0, 1, i) === 1 ? one[0] : -1);
  if (size === 0 || at(0) !== 0) return 0;
  if (hint > 0 && hint <= size && at(hint - 1) === 0 && at(hint) !== 0)
    return hint;
  const chunk = Buffer.alloc(64 * 1024);
  for (let pos = 0; pos < size; pos += chunk.length) {
    const n = fs.readSync(fd, chunk, 0, chunk.length, pos);
    for (let i = 0; i < n; i++) if (chunk[i] !== 0) return pos + i;
    if (n === 0) break;
  }
  return size;
}

export function sweepAccessLog(
  stateDir: string,
  cfg: Pick<AccessLogConfig, "maskQuery" | "maskPaths" | "maxMb">,
): { kept: number; dropped: number } {
  const p = accessPaths(stateDir);
  let fd: number;
  try {
    fd = fs.openSync(p.raw, "r+");
  } catch {
    return { kept: 0, dropped: 0 };
  }
  let kept = 0;
  let dropped = 0;
  try {
    for (let pass = 0; pass < 5; pass++) {
      const size = fs.fstatSync(fd).size;
      if (size === 0) break;
      const start = dataStart(fd, size, lastCut.get(p.raw));
      const buf = Buffer.alloc(size - start);
      const n = fs.readSync(fd, buf, 0, buf.length, start);
      const text = buf.subarray(0, n).toString("utf-8").replace(/\0+/g, "");
      if (text && !text.endsWith("\n")) break;
      if (fs.fstatSync(fd).size !== size && pass < 4) continue;
      const out: string[] = [];
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        const m = maskAccessLine(line, cfg);
        if (m === null) dropped++;
        else out.push(m);
      }
      if (out.length) appendKept(p.log, out.join("\n") + "\n", cfg.maxMb);
      kept += out.length;
      fs.ftruncateSync(fd, 0);
      lastCut.set(p.raw, size);
      break;
    }
  } finally {
    fs.closeSync(fd);
  }
  return { kept, dropped };
}

function unsweptBytes(file: string): number {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return 0;
  }
  try {
    const size = fs.fstatSync(fd).size;
    return size - dataStart(fd, size, lastCut.get(file));
  } finally {
    fs.closeSync(fd);
  }
}

export function rawAccessWarning(
  stateDir: string,
  now: number = Date.now(),
): string | null {
  let st: fs.Stats;
  try {
    st = fs.statSync(accessPaths(stateDir).raw);
  } catch {
    return null;
  }
  const bytes = st.size && unsweptBytes(accessPaths(stateDir).raw);
  if (bytes === 0) return null;
  const age = now - st.mtimeMs;
  if (bytes <= RAW_MAX_BYTES && age <= RAW_STALE_MS) return null;
  return (
    `the edge's raw access log has ${bytes} bytes of unmasked lines` +
    (age > RAW_STALE_MS
      ? `, last written ${Math.round(age / 1000)} s ago`
      : "") +
    `: nothing is masking it. Start Den (${product().cli} web up); it masks and empties the file first.`
  );
}

export function edgeAccessHealthy(
  cfg: {
    args: string[];
    stateDir: string;
    accessLog?: { enabled: boolean };
  },
  now: number = Date.now(),
): string | null {
  if (cfg.accessLog?.enabled !== true) return null;
  if (edgeAccessWarnings(cfg, now).length) return null;
  return `access log on: masked into ${accessPaths(cfg.stateDir).log}, and kept up with`;
}

export function edgeAccessWarnings(
  cfg: { args: string[]; stateDir: string },
  now: number = Date.now(),
): string[] {
  const out: string[] = [];
  if (cfg.args.some((a) => /^-{1,2}accesslog(\.|=|$)/i.test(a)))
    out.push(
      "edge.args sets --accesslog: Traefik then logs every path and query as is, one-time tokens included, where Den can't mask them. Remove it and set edge.access_log: true; Den keeps a masked edge-access.log.",
    );
  const raw = rawAccessWarning(cfg.stateDir, now);
  if (raw) out.push(raw);
  return out;
}
