import type {
  ArchivedHub,
  HubBinding,
  UnrevokedToken,
} from "../hub-link/hub-binding.js";
import { hubOrigin } from "../hub-link/hub-binding.js";
import type { OnboardCheck } from "./doctor-onboard.js";

const hubName = (b: HubBinding | null) =>
  b ? `${b.origin}${b.company ? ` (${b.company})` : ""}` : "an earlier Hub";

export function previousHubLines(o: {
  current: string | null;
  bound: HubBinding | null;
  previous: ArchivedHub[];
  unrevoked: UnrevokedToken[];
}): { lines: string[]; checks: OnboardCheck[] } {
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  const now = o.current ? hubOrigin(o.current) : "";
  const leftover = !!(o.bound && now && o.bound.origin !== now);
  let detail: string;
  if (leftover)
    detail = `this install's Hub state (comment delivery, project links) is still ${hubName(o.bound)}'s, not ${now}'s: restart Den, and it archives that state and offers the projects again`;
  else if (o.previous.length) {
    const last = o.previous[o.previous.length - 1];
    const n = last.projects.length;
    detail = `state from ${o.previous.length === 1 ? "an earlier Hub" : `${o.previous.length} earlier Hubs`} is archived; the last, ${hubName(last.from)}, at ${last.at}, with ${n} project link${n === 1 ? "" : "s"}, in ${last.dir}`;
  } else detail = "no state from an earlier Hub";
  lines.push(`  hub previous  ${leftover ? "⚠" : "✓"}  ${detail}`);
  checks.push({
    id: "hub:previous",
    status: leftover ? "warn" : "ok",
    detail,
    code: leftover ? "leftover_state" : o.previous.length ? "archived" : "none",
  });
  if (o.unrevoked.length) {
    const rows = o.unrevoked.map(
      (u) =>
        `a token for ${u.url} couldn't be revoked there (${u.why}, ${u.at}); it was removed here, and Den tries the revoke again at each start. An admin of that Hub can revoke this install there now`,
    );
    for (const r of rows) lines.push(`  hub token  ⚠  ${r}`);
    checks.push({
      id: "hub:unrevoked",
      status: "warn",
      detail: rows.join("; "),
      code: "unrevoked",
    });
  } else
    checks.push({
      id: "hub:unrevoked",
      status: "ok",
      detail: "no token from an earlier Hub waits on a revoke",
      code: "none",
    });
  return { lines, checks };
}

export async function previousHubDoctor(
  stateDir: string,
  current: string | null,
): Promise<ReturnType<typeof previousHubLines>> {
  const m = await import("../hub-link/hub-binding.js");
  const found = previousHubLines({
    current,
    bound: m.readHubBinding(stateDir),
    previous: m.listPreviousHubs(stateDir),
    unrevoked: m.readUnrevoked(stateDir),
  });
  const url = await import("../hub-link/hub-url.js");
  if (!current || !url.hubVersionSeen(current) || url.hubTellsAgents(current))
    return found;
  const detail = `this Hub is older than ${url.HUB_NAMES_AUTHORS_FROM} and can't say who wrote a message sent with a token, so Den shows those authors as unconfirmed and doesn't act on them as yours`;
  found.lines.push(`  hub authors  ⚠  ${detail}`);
  found.checks.push({
    id: "hub:authors",
    status: "warn",
    detail,
    code: "authors_unconfirmed",
  });
  return found;
}
