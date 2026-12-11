import * as net from "net";

export const PUBLISH_ADDRESSES_KEY = "edge.publish_addresses";

function canonical(entry: unknown): string | null {
  if (typeof entry !== "string") return null;
  if (net.isIPv4(entry)) return entry;
  const inner = /^\[([^\]%]+)\]$/.exec(entry)?.[1];
  if (!inner || !net.isIPv6(inner)) return null;
  return new URL(`http://[${inner}]`).hostname.slice(1, -1);
}

export function parsePublishAddresses(v: unknown): string[] | undefined {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length === 0)
    throw new Error(
      `${PUBLISH_ADDRESSES_KEY} must be a list of IP addresses (leave it out to publish on every address)`,
    );
  const out = v.map((entry) => {
    const address = canonical(entry);
    if (address === null)
      throw new Error(
        `${PUBLISH_ADDRESSES_KEY}: ${JSON.stringify(entry)} is not an IP address (IPv6 goes in brackets: "[::1]")`,
      );
    return address;
  });
  return [...new Set(out)];
}

export const hostPort = (address: string, port: number | string): string =>
  `${address.includes(":") ? `[${address}]` : address}:${port}`;

export const portText = (
  addresses: readonly string[] | undefined,
  port: number,
): string =>
  addresses?.map((a) => hostPort(a, port)).join(" ") ?? `:${port}`;

export function widensPublishAddresses(v: unknown, before?: unknown): boolean {
  const from = before ?? [];
  if (!Array.isArray(v) || !Array.isArray(from)) return true;
  return v.some(
    (a) => !/^(127\.|\[::1\]$)/.test(String(a)) && !from.includes(a),
  );
}

export const checkPublishAddresses = (user: object): void =>
  void parsePublishAddresses(
    (user as { edge?: { publish_addresses?: unknown } }).edge
      ?.publish_addresses,
  );

export function boundPort(
  binds: readonly { HostIp?: unknown; HostPort?: unknown }[],
): string | null {
  const bound = binds.filter(
    (b) => typeof b.HostPort === "string" && b.HostPort,
  );
  if (!bound.length) return null;
  if (bound.every((b) => !b.HostIp)) return String(bound[0]!.HostPort);
  return bound
    .map((b) => hostPort(String(b.HostIp ?? ""), String(b.HostPort)))
    .sort()
    .join(", ");
}

export function publishAddressesText(user: object): string {
  const v = (user as { edge?: { publish_addresses?: unknown } }).edge
    ?.publish_addresses;
  return Array.isArray(v) ? v.join(", ") : "";
}

export function patchPublishAddresses(
  user: object,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && typeof v !== "string")
    return { ok: false, error: `${PUBLISH_ADDRESSES_KEY}: text or null` };
  const list = (v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  try {
    if (list.length) parsePublishAddresses(list);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const target = user as { edge?: Record<string, unknown> };
  const edge = { ...target.edge };
  if (list.length) edge.publish_addresses = list;
  else delete edge.publish_addresses;
  if (Object.keys(edge).length) target.edge = edge;
  else delete target.edge;
  return { ok: true };
}
