import type { HostClient } from "../sessions/client.js";
import {
  inputLineEmpty,
  screenText,
  type TypingScreen,
} from "../shared/agents/trust-prompt.js";

export const UNSENT_MS = 10 * 60_000;
export const SEEN_MS = 3000;
const LANDED_MS = 2000;
const LOOK_MS = 100;

const PROMPT_MARK = /(?:^|\n)[ \t]*(?:│[ \t]*)?[>❯](?![\t\p{Zs}]*\d+[.)])/gu;
const BOX_END = /\n[ \t]*[─━╰]/u;
const ERASE_LINE = "\x15";
const ERASE_MAX = 60;
const NEW_BELOW = 20;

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

export function underPrompt(output: string): number {
  const screen = screenText(output);
  const mark = [...screen.matchAll(PROMPT_MARK)].pop();
  return mark ? alnum(screen.slice(mark.index + mark[0].length)).length : 0;
}

export function sameBox(output: string, text: string, under: number): boolean {
  return boxHolds(output, text) && underPrompt(output) <= under + NEW_BELOW;
}

export async function pressEnter(
  c: HostClient,
  sessionId: string,
  enter: string,
  gone: (screen: string) => boolean,
): Promise<boolean> {
  c.write(sessionId, Buffer.from(enter, "utf-8"));
  await new Promise((r) => setTimeout(r, LOOK_MS));
  return gone(await lookUntil(c, sessionId, LANDED_MS, gone));
}

export interface Unsent {
  text: string;
  at: number;
  footer: number;
  screen: string;
  covered?: boolean;
  erased?: string;
  seen?: boolean;
  pressed?: number;
  pressedScreen?: string;
}

export function mayStillBeThere(
  left: Unsent,
  said: string,
  rt: TypingScreen | undefined,
): boolean {
  if (Date.now() - left.at >= UNSENT_MS) return false;
  if (left.erased !== undefined && said !== left.erased)
    return !inputLineEmpty(said, rt);
  if (!left.covered && !left.seen && screenText(said) === left.screen)
    return true;
  return !!rt?.inputPrompt && !inputLineEmpty(said, rt);
}
