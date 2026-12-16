import { promptOnScreen } from "./trust-prompt.js";

const TITLE = /Held message from another session/;
const DIALOG =
  /Held message from another session[\s\S]*?Deliver this message to Claude[\s\S]*?esc to cancel/;
const AFTER_MAX = 8;

export function heldMessageOnScreen(output: string): boolean {
  return promptOnScreen(output, { match: DIALOG, afterMax: AFTER_MAX });
}

export function heldMessageLine(output: string): string | null {
  return heldMessageOnScreen(output) ? (TITLE.exec(output)?.[0] ?? null) : null;
}
