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
  body: NetBody,
): { ok: true } | { ok: false; error: string } {
  if (body.machine_name !== undefined) {
    const named = patchMachineName(user, body.machine_name);
    if (!named.ok) return named;
  }
  if (body.edge_server !== undefined) {
    const set = patchEdgeServer(
      user as Record<string, unknown>,
      body.edge_server,
    );
    if (!set.ok) return set;
  }
  if (body.edge_publish_addresses === undefined) return { ok: true };
  return patchPublishAddresses(user, body.edge_publish_addresses);
}
