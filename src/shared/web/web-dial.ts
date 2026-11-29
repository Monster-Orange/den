import * as net from "net";

export function webProbeTarget(
  bind: string | undefined,
  port: number,
): { host: string; hostHeader: string } {
  const b = (bind ?? "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  const host = b === "" || b === "0.0.0.0" || b === "::" ? "127.0.0.1" : b;
  return {
    host,
    hostHeader: `${net.isIPv6(host) ? `[${host}]` : host}:${port}`,
  };
}

export function denWebBase(
  port: number,
  bind: string | undefined = process.env.DEN_BIND_HOST,
): string {
  return `http://${webProbeTarget(bind, port).hostHeader}`;
}
