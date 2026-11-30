import * as fs from "fs";
import * as path from "path";
import type { HubProjectLink } from "./hub-project-link.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readStateJson } from "../shared/state-backup.js";

export interface HubNamesDeps {
  linked: () => [string, HubProjectLink][];
  hubProjects: () => Promise<
    { id: string; slug: string; name: string }[] | null
  >;
  write: (ws: string, link: HubProjectLink) => void;
  checked?: (ok: boolean) => void;
  named?: (ws: string, name: string) => void;
}

export async function refreshHubNames(d: HubNamesDeps): Promise<string[]> {
  const linked = d.linked();
  if (!linked.length) return [];
  let hub: Awaited<ReturnType<HubNamesDeps["hubProjects"]>>;
  try {
    hub = await d.hubProjects();
  } catch {
    d.checked?.(false);
    return [];
  }
  d.checked?.(hub !== null && hub !== undefined);
  if (!hub?.length) return [];
  const byId = new Map(hub.map((p) => [p.id, p]));
  const changed: string[] = [];
  for (const [ws, link] of linked) {
    const now = byId.get(link.id);
    if (!now?.name?.trim()) continue;
    try {
      d.named?.(ws, now.name);
    } catch {
      /* empty */
    }
    if (now.name === link.name && now.slug === link.slug) continue;
    try {
      d.write(ws, { id: link.id, slug: now.slug, name: now.name });
      changed.push(ws);
    } catch {
      /* empty */
    }
  }
  return changed;
}

export const HUB_NAMES_CHECK_FILE = "hub-names-check.json";

export interface HubNamesCheck {
  okAt?: string;
  failAt?: string;
}

const iso = (v: unknown): string | undefined =>
  typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : undefined;

export function readHubNamesCheck(stateDir: string): HubNamesCheck {
  try {
    const r = readStateJson(
      stateDir,
      path.join(stateDir, HUB_NAMES_CHECK_FILE),
    );
    if (!r.ok) return {};
    const v = (r.value ?? {}) as Record<string, unknown>;
    const okAt = iso(v.okAt);
    const failAt = iso(v.failAt);
    return { ...(okAt ? { okAt } : {}), ...(failAt ? { failAt } : {}) };
  } catch {
    return {};
  }
}

export function recordHubNamesCheck(
  stateDir: string,
  ok: boolean,
  now: Date = new Date(),
): void {
  const next = {
    ...readHubNamesCheck(stateDir),
    [ok ? "okAt" : "failAt"]: now.toISOString(),
  };
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    const file = path.join(stateDir, HUB_NAMES_CHECK_FILE);
    writeFileAtomic(file, `${JSON.stringify(next)}\n`, { mode: 0o600 });
  } catch {
    /* empty */
  }
}
