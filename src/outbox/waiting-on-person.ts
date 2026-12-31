import { personDialogOnScreen } from "../agents/input-cli.js";
import { accountDialogOnScreen } from "../shared/agents/account-dialog.js";
import { getRuntime } from "../shared/agents/runtimes.js";
import { emptyPromptShown } from "../shared/agents/trust-prompt.js";

export type WaitingKind = "account-switch" | "held-box" | "prompt";

const HELD_BOX =
  /Deliver this message to Claude|Message body \(this is what will be delivered\)|Always deliver held messages\?/;

export const waitingOnPersonKind = (
  runtime: string,
  screen: string,
): WaitingKind | null => {
  if (!screen) return null;
  if (accountDialogOnScreen(screen)) return "account-switch";
  if (HELD_BOX.test(screen)) return "held-box";
  if (
    personDialogOnScreen(runtime, screen) &&
    !emptyPromptShown(screen, getRuntime(runtime))
  )
    return "prompt";
  return null;
};
