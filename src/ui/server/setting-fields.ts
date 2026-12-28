import { gateDir } from "../../gate/store.js";
import { getStateDir } from "../../shared/paths.js";
import { readSettingChanges, settingWriter } from "../../shared/setting-changes.js";
import type { WebAuthConfig } from "../../sign-in/web-session.js";

export function webRowsAndChanges(
  user: { web?: unknown },
  auth: WebAuthConfig,
  localReads: boolean,
) {
  const w = (user.web ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : 10);
  return {
    web_bridge: {
      listen: w.bridge_listen === "off" ? "off" : "auto",
      probeSeconds: num(w.bridge_probe_seconds),
    },
    web_agent_view: { on: auth.agentView, minutes: auth.agentViewMinutes },
    web_local_reads: { need_proof: localReads },
    web_pairing: {
      requestsPerMinute: auth.pairRequestsPerMinute,
      approveAttempts: auth.approveAttempts,
      approveWindowSeconds: auth.approveWindowSeconds,
    },
    web_github: {
      ownerNameTimeoutSeconds: num(w.owner_name_timeout_seconds),
    },
    changed: {
      ...readSettingChanges(getStateDir()),
      ...readSettingChanges(gateDir()),
    },
  };
}

export const signedInHead = (csrf: string) => ({
  csrf,
  actor: "person-browser",
  signedIn: true,
  me: settingWriter(),
});
