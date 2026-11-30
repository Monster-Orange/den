import * as fs from "fs";
import * as path from "path";
import { getStateDir } from "../shared/paths.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readStateJson } from "../shared/state-backup.js";

export interface LinkSeen {
  id: string;
  slug: string;
  at: string;
}

const file = () => path.join(getStateDir(), "hub", "links-seen.json");

export function readLinksSeen(): Record<string, LinkSeen> {
  try {
    const r = readStateJson(getStateDir(), file());
    const v = r.ok ? r.value : null;
    return v && typeof v === "object" ? (v as Record<string, LinkSeen>) : {};
  } catch {
    return {};
  }
}

function write(v: Record<string, LinkSeen>): void {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  writeFileAtomic(f, JSON.stringify(v, null, 1) + "\n", { mode: 0o600 });
}

export function noteLinksSeen(
  workspaces: Record<string, { hub_project?: unknown } | undefined>,
): void {
  try {
    const seen = readLinksSeen();
    let changed = false;
    for (const [ws, cfg] of Object.entries(workspaces)) {
      const l = cfg?.hub_project as
        | { id?: unknown; slug?: unknown }
        | undefined;
      if (!l || typeof l.id !== "string") continue;
      const slug = typeof l.slug === "string" ? l.slug : l.id;
      if (seen[ws]?.id === l.id && seen[ws]?.slug === slug) continue;
      seen[ws] = { id: l.id, slug, at: new Date().toISOString() };
      changed = true;
    }
    if (changed) write(seen);
  } catch {
    /* empty */
  }
}

export function forgetLinkSeen(ws: string): void {
  try {
    const seen = readLinksSeen();
    if (!(ws in seen)) return;
    delete seen[ws];
    write(seen);
  } catch {
    /* empty */
  }
}

export function lostHubLinks(
  workspaces: Record<string, { hub_project?: unknown } | undefined>,
): { ws: string; was: LinkSeen }[] {
  const seen = readLinksSeen();
  return Object.entries(seen)
    .filter(([ws]) => {
      const cfg = workspaces[ws];
      if (!cfg) return false;
      const l = cfg.hub_project as { id?: unknown } | undefined;
      return !l || typeof l.id !== "string";
    })
    .map(([ws, was]) => ({ ws, was }));
}
