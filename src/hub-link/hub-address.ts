import { isServerScope } from "../shared/agents/server-agent.js";
import { patchHubUrl } from "./hub.js";
import type { HeldOpCheck } from "../agents/agent-ops.js";
import type { HeldAsker } from "../approvals/approval-routes.js";

export interface HubAddressDeps {
  readUser: () => Record<string, unknown>;
  writeUser: (user: Record<string, unknown>) => void;
  disconnect: (
    force: boolean,
  ) => Promise<{ ok: boolean; error?: string; message?: string }>;
  changed?: (url: string | null) => Promise<unknown>;
  restart: (reason: string) => Promise<{ ok: boolean; error?: string }>;
  switching: (s: {
    to: string;
    from: string;
    at: string;
  }) => void | Promise<void>;
}

const current = (user: Record<string, unknown>): string => {
  const hub = user.hub as Record<string, unknown> | undefined;
  return typeof hub?.url === "string" ? hub.url.replace(/\/+$/, "") : "";
};
const connected = (user: Record<string, unknown>): boolean =>
  !!(user.hub as Record<string, unknown> | undefined)?.token;

function wanted(a: Record<string, unknown>): string | null {
  const v = typeof a.url === "string" ? a.url.trim() : "";
  return !v || v === "none" ? null : v;
}

export function checkHubAddress(
  d: Pick<HubAddressDeps, "readUser">,
  a: Record<string, unknown>,
  who?: HeldAsker,
): HeldOpCheck<{ url: string | null }> {
  if (who?.project && !isServerScope(who.project))
    return {
      ok: false,
      error: `Hub's address is the whole install's: Den's own agent or a person sets it, not ${who.agent ?? "a project's agent"}`,
    };
  const user = structuredClone(d.readUser());
  const was = current(user);
  const p = patchHubUrl(user, wanted(a));
  if (!p.ok) return p;
  if (p.url === (was || null))
    return {
      ok: false,
      error: p.url
        ? `Hub's address is already ${p.url}; nothing to change`
        : "no Hub address is set; nothing to clear",
    };
  const leaving = connected(d.readUser());
  const switching = !!(leaving && p.url && was);
  type Line = [string, { key: string; vars?: Record<string, string> }];
  const lines: Line[] = [
    p.url
      ? was
        ? [
            `Hub's address: ${was} → ${p.url}.`,
            { key: "ap.det.hub_connect.set", vars: { was, url: p.url } },
          ]
        : [
            `Hub's address: none → ${p.url}.`,
            { key: "ap.det.hub_connect.setNew", vars: { url: p.url } },
          ]
      : [
          `Hub's address ${was} is cleared; this Den stops using Hub.`,
          { key: "ap.det.hub_connect.clear", vars: { was } },
        ],
    ...(switching
      ? [
          [
            `Den stays on ${was} with its key until you sign in to ${p.url}.`,
            { key: "ap.det.hub_connect.keep", vars: { was, url: p.url ?? "" } },
          ] as Line,
          [
            `After your Allow, ${p.url}'s sign-in opens. Once that Hub answers, Den switches to it and ${was} revokes its key; if it fails, Den stays on ${was} and says why.`,
            {
              key: "ap.det.hub_connect.signin",
              vars: { was, url: p.url ?? "" },
            },
          ] as Line,
        ]
      : []),
    ...(leaving && !switching
      ? [
          [
            "Den disconnects from the Hub it uses now first, so that Hub revokes its key.",
            { key: "ap.det.hub_connect.leave" },
          ] as Line,
        ]
      : []),
    ...(switching
      ? []
      : [
          [
            "Then Den restarts, and agents get Hub's tools when they next restart.",
            { key: "ap.det.hub_connect.restart" },
          ] as Line,
        ]),
    ...(p.url && !switching
      ? [
          [
            "You connect in Settings › Hub afterwards: Connect signs you in to Hub there.",
            { key: "ap.det.hub_connect.connect" },
          ] as Line,
        ]
      : []),
  ];
  return {
    ok: true,
    personOnly: true,
    args: { url: p.url },
    summary: p.url ? `set Hub's address to ${p.url}` : "clear Hub's address",
    params: { url: p.url ?? "", was, ...(p.url ? {} : { clears: "1" }) },
    details: lines.map((l) => l[0]),
    detailKeys: lines.map((l) => l[1]),
  };
}

export async function runHubAddress(
  d: HubAddressDeps,
  a: Record<string, unknown>,
): Promise<{
  ok: boolean;
  url?: string | null;
  error?: string;
  next?: string;
  connect?: true;
}> {
  const target = wanted(a);
  const was = current(d.readUser());
  if (connected(d.readUser()) && target && was) {
    const p = patchHubUrl(d.readUser(), target);
    if (!p.ok) return p;
    if (p.url && p.url !== was) {
      await d.switching({ to: p.url, from: was, at: new Date().toISOString() });
      return {
        ok: true,
        url: p.url,
        connect: true,
        next: `Allowed. Den stays on ${was} until your person signs in to ${p.url} (their browser opens its sign-in; Settings › Hub has it too). Then Den switches, and ${was} revokes its key.`,
      };
    }
  }
  if (connected(d.readUser()))
    await d
      .disconnect(false)
      .then((r) => (r.ok ? r : d.disconnect(true)))
      .catch(() => d.disconnect(true))
      .catch(() => undefined);
  const user = d.readUser();
  const p = patchHubUrl(user, target);
  if (!p.ok) return p;
  d.writeUser(user);
  await d.changed?.(p.url).catch(() => undefined);
  const r = await d.restart(
    p.url ? `Hub's address set to ${p.url}` : "Hub's address cleared",
  );
  if (!r.ok) return { ok: false, url: p.url, error: r.error };
  return {
    ok: true,
    url: p.url,
    next: p.url
      ? "Saved; Den is restarting. Tell your person to Connect in Settings › Hub: Connect signs them in to Hub, and agents get Hub's tools after."
      : "Cleared; Den is restarting without Hub.",
  };
}
