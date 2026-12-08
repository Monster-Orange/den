import { gateDir } from "../../gate/store.js";
import { getStateDir } from "../../shared/paths.js";
import { readSettingChanges } from "../../shared/setting-changes.js";

export function webRowsAndChanges(user: { web?: unknown }) {
  const w = (user.web ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : 10);
  return {
    web_bridge: {
      listen: w.bridge_listen === "off" ? "off" : "auto",
      probeSeconds: num(w.bridge_probe_seconds),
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
