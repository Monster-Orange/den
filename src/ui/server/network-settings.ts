import {
  machineNameSetting,
  patchMachineName,
} from "../../shared/cli-command.js";
import {
  patchPublishAddresses,
  publishAddressesText,
} from "../../edge/publish-addresses.js";

export const networkSettingsData = (
  user: Parameters<typeof machineNameSetting>[0],
) => ({
  edge_publish_addresses: publishAddressesText(user),
  machine_name: machineNameSetting(user),
});

export function patchNetworkSettings(
  user: object,
  body: { machine_name?: unknown; edge_publish_addresses?: unknown },
): { ok: true } | { ok: false; error: string } {
  if (body.machine_name !== undefined) {
    const named = patchMachineName(user, body.machine_name);
    if (!named.ok) return named;
  }
  if (body.edge_publish_addresses === undefined) return { ok: true };
  return patchPublishAddresses(user, body.edge_publish_addresses);
}
