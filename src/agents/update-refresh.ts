import {
  restartMany,
  type RestartOutcome,
  type RestartPlan,
} from "./restart-many.js";
import { staleAgents } from "./rows-cli.js";
export { skippedAudit } from "./restart-stale-support.js";
import type { AgentsResolved } from "./agent-ops.js";
import type { NotificationStore } from "../notifications/notifications.js";
import { engineVersion } from "../shared/paths.js";
import { readUpdateState } from "../updates/den-update.js";
import type { RestartLive } from "../ui/server/restart-live.js";

const UPDATE_WATCH_MAX_MS = 60 * 60_000;
const UPDATE_WATCH_POLL_MS = 5_000;

export const REFRESHED_SUBJECT = "record:den-agents-refreshed";

export interface UpdateRefresh {
  did: "off" | "no_update" | "ran";
  plan: RestartPlan[];
}

async function goodUpdate(
  stateDir: string,
  installed: string,
  pollMs: number,
): Promise<boolean> {
  const until = Date.now() + UPDATE_WATCH_MAX_MS;
  for (;;) {
    const s = readUpdateState(stateDir);
    if (!s || s.to !== installed) return false;
    if (s.state === "good") return true;
    if (s.state !== "watching" || Date.now() >= until) return false;
    await new Promise<void>((go) => setTimeout(go, pollMs).unref());
  }
}

function enabled(d: AgentsResolved): boolean {
  try {
    return d.agentsConfig().restartAfterUpdate !== false;
  } catch {
    return false;
  }
}

export async function refreshAfterUpdate(
  d: AgentsResolved,
  o: {
    live: RestartLive;
    store: Pick<NotificationStore, "add">;
    slot: (id: string, workspace: string) => Promise<() => void>;
    pollMs?: number;
    onDone?: (r: RestartOutcome) => void;
  },
): Promise<UpdateRefresh> {
  const installed = engineVersion();
  if (!enabled(d)) return { did: "off", plan: [] };
  if (
    !installed ||
    !(await goodUpdate(
      d.stateDir(),
      installed,
      o.pollMs ?? UPDATE_WATCH_POLL_MS,
    ))
  )
    return { did: "no_update", plan: [] };
  const old = (await staleAgents(d, { fresh: true })).filter(
    (a) => a.stale.den,
  );
  const mine = o.live.claim(old);
  const refreshed: string[] = [];
  const tell = (r: RestartOutcome) => {
    o.live.done(r);
    if (r.outcome === "restarted") {
      refreshed.push(r.id);
      const ids = refreshed.join(", ");
      o.store.add({
        kind: "service",
        subject: `${REFRESHED_SUBJECT}-${installed}`,
        scope: "workspace/den-server",
        text: `Restarted for Den ${installed}'s tools: ${ids}`,
        msg: {
          key: "bell.m.agentsRefreshed",
          vars: { ids, n: refreshed.length, v: installed },
        },
        link: "/agents",
      });
    }
    o.onDone?.(r);
  };
  try {
    const early: RestartOutcome[] = [];
    let begun = false;
    const plan = await restartMany(
      d,
      mine.map((a) => ({ id: a.id, workspace: a.workspace })),
      {
        ...(o.pollMs !== undefined ? { pollMs: o.pollMs } : {}),
        slot: o.slot,
        waitHelpers: true,
        onDone: (r) => (begun ? tell(r) : void early.push(r)),
      },
    );
    o.live.begin(plan, { tell: true });
    begun = true;
    for (const r of early.splice(0)) tell(r);
    return { did: "ran", plan };
  } finally {
    o.live.release(mine);
  }
}
