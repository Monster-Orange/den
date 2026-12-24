import { hubCall } from "./hub.js";
import { denWire } from "./hub-wire.js";

export async function hubInboxInstall(
  url: string,
  token: string,
  after?: string,
): Promise<Record<string, unknown>> {
  const q = new URLSearchParams({
    scope: "install",
    ...(after ? { after } : {}),
  });
  return hubCall(
    `${url}/api/inbox?${q}`,
    { method: "GET", headers: denWire(token) },
    { timeoutMs: 10_000 },
  );
}
