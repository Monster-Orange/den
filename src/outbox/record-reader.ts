import * as fs from "node:fs";

const TAIL_BYTES = 2 * 1024 * 1024;

export const recordHasId = (file: string, id: string): boolean => {
  if (!id) return false;
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\[den:${escaped}[\\] ]`).test(buf.toString("utf8"));
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
};
