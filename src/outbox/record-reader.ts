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

const inOwnQueue = (line: string): boolean => {
  if (!line.startsWith("{")) return false;
  try {
    return (JSON.parse(line) as { type?: unknown }).type === "queue-operation";
  } catch {
    return false;
  }
};

const marker = (id: string): RegExp =>
  new RegExp(`\\[den:${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\] ]`, "g");

export const recordCountId = (file: string, id: string): number => {
  if (!id) return 0;
  const text = tail(file);
  if (text === null) return 0;
  const re = marker(id);
  let n = 0;
  for (const line of text.split("\n")) {
    if (!line.includes("[den:") || inOwnQueue(line)) continue;
    n += (line.match(re) ?? []).length;
  }
  return n;
};

export const recordHasId = (file: string, id: string): boolean => recordCountId(file, id) > 0;

export const recordQueuedId = (file: string, id: string): boolean => {
  if (!id) return false;
  const text = tail(file);
  if (text === null) return false;
  const re = marker(id);
  return text.split("\n").some((line) => {
    if (!line.includes("[den:") || !inOwnQueue(line)) return false;
    re.lastIndex = 0;
    return re.test(line);
  });
};
