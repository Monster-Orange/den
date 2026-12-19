import { checkIntent } from "../../shared/agents/permissions.js";
import type { UserConfig } from "../../shared/den-config.js";
import { choiceRows, patchPairChoices } from "../../agents/account-pairs.js";
import { getStateDir } from "../../shared/paths.js";

export const agentSettingsData = (user: UserConfig) => ({
  agents_default_mode: user.agents?.default_mode ?? null,
  agents_account_pairs: choiceRows(getStateDir(), user),
});

export function patchDefaultMode(
  user: UserConfig,
  body: { agents_default_mode?: unknown; agents_account_pairs?: unknown },
): { ok: true; changed: boolean } | { ok: false; error: string } {
  const pairs = patchPairChoices(
    user,
    getStateDir(),
    body.agents_account_pairs,
  );
  if (!pairs.ok) return pairs;
  const value = body.agents_default_mode;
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
