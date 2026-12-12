import { checkIntent } from "../../shared/agents/permissions.js";
import type { UserConfig } from "../../shared/den-config.js";

export function patchDefaultMode(
  user: UserConfig,
  value: unknown,
): { ok: true; changed: boolean } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, changed: false };
  const agents = { ...(user.agents ?? {}) };
  if (value === null || value === "") delete agents.default_mode;
  else
    try {
      agents.default_mode = checkIntent(value, "agents_default_mode");
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  if (Object.keys(agents).length) user.agents = agents;
  else delete user.agents;
  return { ok: true, changed: true };
}
