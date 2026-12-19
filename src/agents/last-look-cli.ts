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
  boxAsPressed,
  echoes,
  keepTyped,
  pressEnter,
  recallTyped,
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

type PressCtx = {
  rt: ReturnType<typeof getRuntime>;
  runtime: string;
  text: string;
  now: string;
  enter: Parameters<typeof pressEnter>[2];
  o: { held?: () => boolean; lenient?: boolean };
  forget: () => void;
  footer: number;
  mine: ReturnType<typeof recallTyped>;
  dir: string;
};

export async function pressTyped(
  c: HostClient,
  sessionId: string,
  x: PressCtx,
): Promise<boolean> {
  const { rt, runtime, text, now, dir } = x;
  const before = underPrompt(now);
  const last = await screenOf(c, sessionId);
  const at = typedCheck(last, rt, text, x.footer);
  const unmarked = x.o.lenient && at === "not_at_prompt" && !markOnScreen(last);
  const inBox = !sameBox(now, text, before) || sameBox(last, text, before);
  if (!unmarked && (at !== "ok" || !inBox)) {
    if (x.mine) keepTyped(dir, sessionId, { ...x.mine, seen: true });
    return false;
  }
  if (x.mine)
    keepTyped(dir, sessionId, {
      ...x.mine,
      seen: true,
      pressed: before,
      pressedBox: boxAsPressed(now),
      pressedUnder: underAsPressed(now),
      echoed: echoes(now, text),
    });
  if (x.o.held?.()) return false;
  const gone = (y: string) =>
    !rt?.inputPrompt ||
    typingCheck(y, getRuntime(runtime)) === "dialog" ||
    !sameBox(y, text, before);
  if (await pressEnter(c, sessionId, x.enter, gone, rt)) {
    x.forget();
    return true;
  }
  return false;
}
