export const SOCKET_KEY = "outbox.socket_route";

export const socketRouteOn = (user: unknown): boolean =>
  (user as { outbox?: { socket_route?: unknown } } | null)?.outbox
    ?.socket_route !== false;

export const readSwitch = (read: () => unknown): boolean => {
  try {
    return socketRouteOn(read());
  } catch {
    return true;
  }
};

export const socketRouteEnabled = (read: () => unknown): boolean =>
  process.env.DEN_OUTBOX_SOCKET_ROUTE === "off" ? false : readSwitch(read);

export function patchSocketRoute(
  user: Record<string, unknown>,
  v: unknown,
): { ok: true } | { ok: false; error: string } {
  if (v !== null && typeof v !== "boolean")
    return { ok: false, error: `${SOCKET_KEY} must be true or false` };
  const outbox = {
    ...((user.outbox as Record<string, unknown> | undefined) ?? {}),
  };
  if (v === null) delete outbox.socket_route;
  else outbox.socket_route = v;
  if (Object.keys(outbox).length) user.outbox = outbox;
  else delete user.outbox;
  return { ok: true };
}
