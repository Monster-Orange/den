import type { HostClient } from "../sessions/client.js";
import { screenText } from "../shared/agents/trust-prompt.js";

export const SEEN_MS = 3000;
const LANDED_MS = 2000;
const LOOK_MS = 100;

const PROMPT_MARK = /(?:^|\n)[ \t]*(?:│[ \t]*)?[>❯](?![\t\p{Zs}]*\d+[.)])/gu;
const BOX_END = /\n[ \t]*[─━╰]/u;
const ERASE_LINE = "\x15";
const ERASE_MAX = 60;

const alnum = (s: string): string => s.replace(/[^\p{L}\p{N}]/gu, "");

export function boxHolds(output: string, text: string): boolean {
  const screen = screenText(output);
  const mark = [...screen.matchAll(PROMPT_MARK)].pop();
  if (!mark) return false;
  const box = screen.slice(mark.index + mark[0].length).split(BOX_END)[0]!;
  if (/\[Pasted [^\]\n]*\]/.test(box)) return true;
  const typed = alnum(box);
  return !!typed && alnum(text).includes(typed.slice(0, 40));
}

export async function screenOf(
  c: HostClient,
  sessionId: string,
): Promise<string> {
  return (await c.scrollback(sessionId, 256 * 1024)).toString("utf-8");
}

export async function lookUntil(
  c: HostClient,
  sessionId: string,
  ms: number,
  done: (screen: string) => boolean,
): Promise<string> {
  const deadline = Date.now() + ms;
  for (;;) {
    const now = await screenOf(c, sessionId);
    if (done(now) || Date.now() >= deadline) return now;
    await new Promise((r) => setTimeout(r, LOOK_MS));
  }
}

export async function eraseTyped(
  c: HostClient,
  sessionId: string,
  text: string,
): Promise<void> {
  const lines = Math.min(ERASE_MAX, text.split("\n").length * 2 + 1);
  for (let i = 0; i < lines; i++) {
    c.write(sessionId, Buffer.from(ERASE_LINE, "utf-8"));
    await new Promise((r) => setTimeout(r, 10));
  }
}

export async function pressEnter(
  c: HostClient,
  sessionId: string,
  enter: Buffer,
  sent: (screen: string) => boolean,
  held?: () => boolean,
): Promise<boolean> {
  for (let press = 0; press < 2; press++) {
    if (held?.()) return false;
    c.write(sessionId, enter);
    await new Promise((r) => setTimeout(r, LOOK_MS));
    if (sent(await lookUntil(c, sessionId, LANDED_MS, sent))) return true;
  }
  return false;
}
