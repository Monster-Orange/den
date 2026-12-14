import type { HostClient } from "../sessions/client.js";
import {
  inputLineEmpty,
  screenText,
  typedCheck,
  typingCheck,
  type TypingCheck,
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
const NARROW_COLUMNS = 40;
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

async function eraseTyped(
  c: HostClient,
  sessionId: string,
  text: string,
): Promise<void> {
  const lines = Math.min(
    ERASE_MAX,
    text.split("\n").length * 2 + Math.ceil(text.length / NARROW_COLUMNS),
  );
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
  covered?: boolean;
  seen?: boolean;
  pressed?: number;
  pressedScreen?: string;
}

function mayStillBeThere(
  left: Unsent,
  said: string,
  rt: TypingScreen | undefined,
): boolean {
  if (Date.now() - left.at >= UNSENT_MS) return false;
  if (!left.covered && !left.seen) return true;
  return !!rt?.inputPrompt && !inputLineEmpty(said, rt);
}

export const unsent = new Map<string, Unsent>();

export function ownTextShown(
  left: Unsent,
  screen: string,
  rt: TypingScreen | undefined,
): boolean {
  return (
    Date.now() - left.at < UNSENT_MS &&
    !inputLineEmpty(screen, rt) &&
    typedCheck(screen, rt, left.text, left.footer) === "ok"
  );
}

export async function settleOwnText(
  c: HostClient,
  sessionId: string,
  rt: TypingScreen | undefined,
  o: {
    left: Unsent;
    text: string;
    said: string;
    check: TypingCheck;
    held?: () => boolean;
  },
): Promise<{ said: string; check: TypingCheck; resume: boolean } | null> {
  const { left, said, check } = o;
  const found = { said, check, resume: false };
  const shown = ownTextShown(left, said, rt);
  if (shown && left.text === o.text) return { said, check: "ok", resume: true };
  if (shown && !left.seen && !left.covered && !o.held?.()) {
    await eraseTyped(c, sessionId, left.text);
    const empty = await lookUntil(c, sessionId, SEEN_MS, (x) =>
      inputLineEmpty(x, rt),
    );
    if (!inputLineEmpty(empty, rt)) return null;
    unsent.delete(sessionId);
    return {
      said: empty,
      check: typingCheck(empty, rt),
      resume: false,
    };
  }
  if (check !== "ok") return found;
  if (shown || mayStillBeThere(left, said, rt))
    return { ...found, check: "not_at_prompt" };
  unsent.delete(sessionId);
  return found;
}
