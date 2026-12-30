import {
  machineNameSetting,
  patchMachineName,
} from "../../shared/cli-command.js";
import {
  patchPublishAddresses,
  publishAddressesText,
} from "../../edge/publish-addresses.js";
import { edgeServerMode, patchEdgeServer } from "../../edge/server-mode.js";
import { getDistRoot } from "../../shared/paths.js";

function edgeServerInForce(): "auto" | "off" {
  try {
    return edgeServerMode(getDistRoot());
  } catch {
    return "auto";
  }
}

export const netData = (user: Parameters<typeof machineNameSetting>[0]) => ({
  edge_publish_addresses: publishAddressesText(user),
  edge_server: edgeServerInForce(),
  machine_name: machineNameSetting(user),
});

export interface NetBody {
  machine_name?: unknown;
  edge_publish_addresses?: unknown;
  edge_server?: unknown;
}

export function netPatch(
  user: object,
  machineName: unknown,
  addresses: unknown,
  edgeServer?: unknown,
): { ok: true } | { ok: false; error: string } {
  if (machineName !== undefined) {
    const named = patchMachineName(user, machineName);
    if (!named.ok) return named;
  }
  if (edgeServer !== undefined) {
    const set = patchEdgeServer(user as Record<string, unknown>, edgeServer);
    if (!set.ok) return set;
  }
  if (addresses === undefined) return { ok: true };
  return patchPublishAddresses(user, addresses);
}
