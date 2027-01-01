import { getRuntime } from "../shared/agents/runtimes.js";
import {
  type TypingCheck,
  type TypingScreen,
  inputLineWords,
  markOnScreen,
  typedCheck,
  typingCheck,
} from "../shared/agents/trust-prompt.js";
import type { HostClient } from "../sessions/client.js";
import {
  MAX_PRESSES,
  boxAsPressed,
  boxChanged,
  boxShown,
  echoes,
  keepTyped,
  pressEnter,
  recallTyped,
  takeBackTyped,
  sameBox,
  screenOf,
  underAsPressed,
  underPrompt,
} from "./typed-box-cli.js";

export function freshCheck(
  screen: string,
  rt: TypingScreen | undefined,
  own: string,
  lenient: boolean | undefined,
): TypingCheck {
  const seen = typingCheck(screen, rt, own);
  return lenient && seen === "not_at_prompt" && !markOnScreen(screen)
    ? "ok"
    : seen;
}

export function heldBeforeText(
  screen: string,
  look: (s: string) => TypingCheck,
  rt: TypingScreen | undefined,
  o: { onDialog?: () => void; onNotAtPrompt?: () => void },
): boolean {
  const seen = look(screen);
  if (seen === "dialog") o.onDialog?.();
  else if (seen !== "ok" || inputLineWords(screen, rt, true))
    o.onNotAtPrompt?.();
  else return false;
  return true;
}

export async function giveUpTyped(
  c: HostClient,
  sessionId: string,
  rt: TypingScreen | undefined,
  dir: string,
  o: { held?: () => boolean; onGaveUp?: () => void },
): Promise<false> {
  const left = recallTyped(dir, sessionId);
  const forget = () => keepTyped(dir, sessionId, undefined);
  if (left)
    await takeBackTyped(c, sessionId, rt, { left, forget, held: o.held });
  forget();
  o.onGaveUp?.();
  return false;
}

export type PlainTyping = {
  onDraft?: "wait" | "refuse";
  recordId?: string;
  onGaveUp?: () => void;
};

type PressCtx = {
  rt: ReturnType<typeof getRuntime>;
  runtime: string;
  text: string;
  now: string;
  enter: Parameters<typeof pressEnter>[2];
  o: {
    held?: () => boolean;
    lenient?: boolean;
    onGaveUp?: () => void;
    onNotAtPrompt?: () => void;
  };
  forget: () => void;
  footer: number;
  mine: ReturnType<typeof recallTyped>;
  dir: string;
};

async function pressTyped(
  c: HostClient,
  sessionId: string,
  x: PressCtx,
): Promise<boolean | "spent"> {
  const { rt, runtime, text, now, dir } = x;
  const presses = x.mine?.presses ?? 0;
  if (presses >= MAX_PRESSES) return "spent";
  const before = underPrompt(now);
  const last = await screenOf(c, sessionId);
  const at = typedCheck(last, rt, text, x.footer);
  const unmarked = x.o.lenient && at === "not_at_prompt" && !markOnScreen(last);
  const inBox = !sameBox(now, text, before) || sameBox(last, text, before);
  if (!unmarked && (at !== "ok" || !inBox)) {
    if (x.mine) keepTyped(dir, sessionId, { ...x.mine, seen: true });
    return false;
  }
  if (presses && x.mine && boxChanged(last, rt, x.mine)) return "spent";
  const kept = x.mine && {
    ...x.mine,
    seen: true,
    pressedShown: x.mine.pressedShown ?? boxShown(now),
    pressed: before,
    pressedBox: boxAsPressed(now),
    pressedUnder: underAsPressed(now),
    echoed: echoes(now, text),
  };
  if (kept) keepTyped(dir, sessionId, kept);
  if (x.o.held?.()) return false;
  if (kept) keepTyped(dir, sessionId, { ...kept, presses: presses + 1 });
  const gone = (y: string) =>
    !rt?.inputPrompt ||
    typingCheck(y, getRuntime(runtime)) === "dialog" ||
    !sameBox(y, text, before);
  if (await pressEnter(c, sessionId, x.enter, gone, rt)) {
    x.forget();
    return true;
  }
  return presses + 1 >= MAX_PRESSES ? "spent" : false;
}

export async function pressOrGiveUp(
  c: HostClient,
  sessionId: string,
  x: PressCtx,
): Promise<boolean> {
  const pressed = await pressTyped(c, sessionId, x);
  if (pressed === "spent") return giveUpTyped(c, sessionId, x.rt, x.dir, x.o);
  if (!pressed) x.o.onNotAtPrompt?.();
  return pressed;
}
