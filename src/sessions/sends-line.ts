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
