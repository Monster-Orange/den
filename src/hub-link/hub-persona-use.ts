import { keptHubSlug } from "../shared/agents/hub-personas.js";
import { listRecords } from "../shared/agents/records.js";
import { hubCall, HubCallError } from "./hub.js";

export const PERSONAS_USED_PATH = "/api/personas-used";
const FIRST_WAIT_MS = 60_000;
const MAX_WAIT_MS = 60 * 60_000;

export interface PersonaUse {
  slug: string;
  version: number;
  agents: number;
}

export type ReportOutcome =
  | "sent"
  | "same"
  | "waiting"
  | "retry"
  | "refused"
  | "unlinked";

interface ReportOpts {
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  log?: (line: string) => void;
}

export interface LinkedHub {
  url: string;
  token: string;
  company?: string;
}

interface Marker {
  key: string;
  wait: number;
  until: number;
}

const markers = new Map<string, Marker>();
const running = new Map<string, Promise<ReportOutcome>>();

export function personaUse(stateDir: string, hub: LinkedHub): PersonaUse[] {
  const rows = new Map<string, PersonaUse>();
  for (const rec of listRecords(stateDir)) {
    const slug = keptHubSlug(stateDir, hub, rec);
    if (!slug || rec.testBed) continue;
    const version = rec.personaPin!;
    const id = `${slug}@${version}`;
    const row = rows.get(id) ?? { slug, version, agents: 0 };
    rows.set(id, { ...row, agents: row.agents + 1 });
  }
  return [...rows.values()].sort(
    (a, b) => a.slug.localeCompare(b.slug) || a.version - b.version,
  );
}

async function send(
  stateDir: string,
  hub: LinkedHub,
  opts: ReportOpts,
): Promise<ReportOutcome> {
  const base = hub.url.replace(/\/+$/, "");
  const body = JSON.stringify({ personas: personaUse(stateDir, hub) });
  const key = JSON.stringify([base, hub.company ?? "", hub.token, body]);
  const now = (opts.now ?? Date.now)();
  const last = markers.get(stateDir);
  if (last?.key === key) {
    if (!last.wait) return "same";
    if (now < last.until) return "waiting";
  }
  try {
    await hubCall(
      `${base}${PERSONAS_USED_PATH}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${hub.token}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body,
      },
      opts,
    );
    markers.set(stateDir, { key, wait: 0, until: 0 });
    return "sent";
  } catch (e) {
    const retry =
      !(e instanceof HubCallError) ||
      e.kind === "unreachable" ||
      e.status === 404 ||
      e.status === 429;
    const wait = !retry
      ? Infinity
      : last?.key === key
        ? Math.min(last.wait * 2, MAX_WAIT_MS)
        : FIRST_WAIT_MS;
    markers.set(stateDir, { key, wait, until: now + wait });
    if (!retry) {
      const status = e instanceof HubCallError ? (e.status ?? e.kind) : "";
      (opts.log ?? console.warn)(
        `hub personas used: Hub refused the list (${status}); Den waits until the list or the token changes`,
      );
    }
    return retry ? "retry" : "refused";
  }
}

export async function reportPersonaUse(
  stateDir: string,
  hub: LinkedHub | null,
  opts: ReportOpts = {},
): Promise<ReportOutcome> {
  if (!hub) return "unlinked";
  const busy = running.get(stateDir);
  if (busy) return busy;
  const run = send(stateDir, hub, opts).finally(() => running.delete(stateDir));
  running.set(stateDir, run);
  return run;
}
