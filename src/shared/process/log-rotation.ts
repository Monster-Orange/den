
import * as fs from "fs";
import * as path from "path";
import { MAX_LOG_BYTES, ROTATED_KEEP_BYTES } from "../constants.js";

import { product } from "../product.js";
export function openLogNoFollow(p: string, truncate = false): number {
  const c = fs.constants;
  const flags =
    c.O_WRONLY | c.O_CREAT | c.O_NOFOLLOW | (truncate ? c.O_TRUNC : c.O_APPEND);
  let fd: number;
  try {
    fd = fs.openSync(p, flags, 0o600);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ELOOP")
      throw new Error(`${p} is a link: Den won't write a log through it`);
    throw e;
  }
  try {
    fs.fchmodSync(fd, 0o600);
  } catch (e) {
    fs.closeSync(fd);
    throw e;
  }
  return fd;
}

export function rotatedPathFor(logPath: string): string {
  return `${logPath}.1`;
}

export function rotateIfOversized(
  logPath: string,
  maxBytes: number = MAX_LOG_BYTES,
  keepBytes: number = ROTATED_KEEP_BYTES,
): boolean {
  let size: number;
  try {
    const st = fs.lstatSync(logPath);
    if (!st.isFile()) return false;
    size = st.size;
  } catch {
    return false;
  }
  if (size <= maxBytes) return false;

  try {
    copyTail(logPath, rotatedPathFor(logPath), Math.min(keepBytes, size));
    fs.truncateSync(logPath, 0);
    fs.appendFileSync(
      logPath,
      `\n─── ${product().cli} rotated ${new Date().toISOString()} — earlier output in ${path.basename(rotatedPathFor(logPath))} ───\n`,
    );
    return true;
  } catch {
    return false;
  }
}

function copyTail(from: string, to: string, bytes: number): void {
  const src = fs.openSync(from, "r");
  try {
    const size = fs.fstatSync(src).size;
    let start = Math.max(0, size - bytes);
    if (start > 0) {
      const probe = Buffer.alloc(Math.min(64 * 1024, size - start));
      const read = fs.readSync(src, probe, 0, probe.length, start);
      const nl = probe.subarray(0, read).indexOf(0x0a);
      if (nl !== -1) start += nl + 1;
    }
    const dst = openLogNoFollow(to, true);
    try {
      const buf = Buffer.alloc(1024 * 1024);
      let pos = start;
      for (;;) {
        const read = fs.readSync(src, buf, 0, buf.length, pos);
        if (read <= 0) break;
        fs.writeSync(dst, buf, 0, read);
        pos += read;
      }
    } finally {
      fs.closeSync(dst);
    }
  } finally {
    fs.closeSync(src);
  }
}

export function makeLogsPrivate(logRoot: string): void {
  const walk = (p: string) => {
    let st: fs.Stats;
    try {
      st = fs.lstatSync(p);
    } catch {
      return;
    }
    if (st.isSymbolicLink()) return;
    try {
      fs.chmodSync(p, st.isDirectory() ? 0o700 : 0o600);
    } catch {
      return;
    }
    if (!st.isDirectory()) return;
    let names: string[];
    try {
      names = fs.readdirSync(p);
    } catch {
      return;
    }
    for (const n of names) walk(path.join(p, n));
  };
  walk(logRoot);
}

export function sweepLogs(
  logRoot: string,
  maxBytes: number = MAX_LOG_BYTES,
): string[] {
  const rotated: string[] = [];
  let dirs: fs.Dirent[];
  try {
    dirs = fs.readdirSync(logRoot, { withFileTypes: true });
  } catch {
    return rotated;
  }
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue;
    const sub = path.join(logRoot, dir.name);
    let files: string[];
    try {
      files = fs.readdirSync(sub);
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.endsWith(".log")) continue;
      const full = path.join(sub, file);
      if (rotateIfOversized(full, maxBytes)) rotated.push(full);
    }
  }
  return rotated;
}
