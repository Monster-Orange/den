import { agentOpAccess } from "../secrets/agent-op.js";
import { readSecretsConfig } from "../secrets/stores/index.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export const OP_ACCESS_SETTINGS_LINK = "/settings?q=1password";

export function opAccessCheck(ok: boolean, inUse: boolean): OnboardCheck {
  return {
    id: "agents-1password",
    status: !ok && inUse ? "warn" : "ok",
    code: ok ? "yes" : "no",
    detail: `Agents can read 1Password: ${ok ? "yes" : "no"}`,
    ...(ok ? {} : { settings: OP_ACCESS_SETTINGS_LINK }),
  };
}

export async function opAccessRow(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ check: OnboardCheck; line: string }> {
  let source: string | undefined;
  let provider: string | undefined;
  try {
    const cfg = readSecretsConfig();
    source = cfg.onepassword?.token ?? undefined;
    provider = cfg.provider;
  } catch {
    source = undefined;
  }
  const ok = await agentOpAccess({ source, env });
  const check = opAccessCheck(
    ok,
    source !== undefined || provider === "1password",
  );
  const hint = ok ? "" : ` (Settings › Secrets: ${OP_ACCESS_SETTINGS_LINK})`;
  return { check, line: `${check.detail}${hint}` };
}
