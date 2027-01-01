import type { SessionInfo } from "./types.js";

export function sendsLine(data: Buffer): boolean {
  const typed = data
    .toString("latin1")
    .split("\u001b[200~")
    .map((part, i) => (i ? (part.split("\u001b[201~")[1] ?? "") : part))
    .join("");
  return typed
    .split("\r")
    .slice(0, -1)
    .some((before) => !before.endsWith("\u001b"));
}

export function typedAs(data: Buffer): [sent: boolean, moved: boolean] {
  const keys = data.toString("latin1");
  const moved = ["\u001b[A", "\u001b[B", "\u001bOA", "\u001bOB", "\t"];
  return [sendsLine(data), moved.some((k) => keys.includes(k))];
}

export const personSent = (data: Buffer, person: unknown): boolean =>
  person === true && sendsLine(data);

export function stampInput(
  info: SessionInfo,
  bytes: Buffer,
  person: unknown,
  writeId: unknown,
): void {
  info.inputAt = new Date().toISOString();
  info.writeId = typeof writeId === "string" ? writeId : "";
  if (personSent(bytes, person)) info.sentAt = info.inputAt;
  if (!info.writeId && sendsLine(bytes)) info.lineAt = info.inputAt;
}
