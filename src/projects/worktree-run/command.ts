import { readManifest } from "../manifest/read-manifest.js";
import { HIDDEN_CHARS } from "./checkout.js";

export type CheckoutCommand =
  | { ok: true; command: string }
  | { ok: false; code: "no-command" | "interactive" | "bad-characters" };

export function commandIn(dir: string, subsystem: string): CheckoutCommand {
  const def = readManifest(dir)?.services?.[subsystem]?.commands?.local?.["up"];
  if (!def) return { ok: false, code: "no-command" };
  if (typeof def !== "string" && def.interactive)
    return { ok: false, code: "interactive" };
  const command = (typeof def === "string" ? def : def.cmd).replace(/\n+$/, "");
  if (!command.trim()) return { ok: false, code: "no-command" };
  if (HIDDEN_CHARS.test(command)) return { ok: false, code: "bad-characters" };
  return { ok: true, command };
}
