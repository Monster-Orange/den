import * as fs from "node:fs";

const TAIL_BYTES = 2 * 1024 * 1024;

const tail = (file: string): string | null => {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    return buf.toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
};

const marker = (id: string): RegExp =>
  new RegExp(`\\[den:${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\] ]`, "g");

export const recordCountId = (file: string, id: string): number => {
  if (!id) return 0;
  const text = tail(file);
  return text === null ? 0 : (text.match(marker(id)) ?? []).length;
};

export const recordHasId = (file: string, id: string): boolean => recordCountId(file, id) > 0;
