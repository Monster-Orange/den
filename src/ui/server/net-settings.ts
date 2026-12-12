import {
  machineNameSetting,
  patchMachineName,
} from "../../shared/cli-command.js";
import {
  patchPublishAddresses,
  publishAddressesText,
} from "../../edge/publish-addresses.js";

export const netData = (
  user: Parameters<typeof machineNameSetting>[0],
) => ({
  edge_publish_addresses: publishAddressesText(user),
  machine_name: machineNameSetting(user),
});

export function netPatch(
  user: object,
  machineName: unknown,
  addresses: unknown,
): { ok: true } | { ok: false; error: string } {
  if (machineName !== undefined) {
    const named = patchMachineName(user, machineName);
    if (!named.ok) return named;
  }
  if (addresses === undefined) return { ok: true };
  return patchPublishAddresses(user, addresses);
}
