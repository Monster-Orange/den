import * as net from "net";

export function isDockerBridgeAddress(addr: string): boolean {
  const a = addr.trim();
  if (!net.isIPv4(a)) return false;
  const [x, y] = a.split(".").map(Number);
  return x === 172 && y >= 16 && y <= 31;
}
