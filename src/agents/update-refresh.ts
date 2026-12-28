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
import { agentReadiness, type ScreenReadiness } from "./screen-dialog.js";
import { readUpdateState } from "../updates/den-update.js";
import type { RestartLive } from "../ui/server/restart-live.js";

const UPDATE_WATCH_MAX_MS = 60 * 60_000;
const UPDATE_WATCH_POLL_MS = 5_000;
const READY_MAX_MS = 60_000;
const READY_POLL_MS = 1_000;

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

async function settledScreen(
  look: () => Promise<ScreenReadiness>,
  maxMs: number,
  pollMs: number,
): Promise<ScreenReadiness> {
  const until = Date.now() + maxMs;
  for (;;) {
    const seen = await look();
    if (seen !== "starting" || Date.now() >= until) return seen;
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
    readiness?: (id: string) => Promise<ScreenReadiness>;
    readyMs?: number;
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
  const waiting: string[] = [];
  const looks: Promise<void>[] = [];
  const say = () => {
    const ids = refreshed.join(", ");
    const vars = { ids, n: refreshed.length, v: installed };
    const asks = waiting.join(", ");
    o.store.add({
      kind: "service",
      subject: `${REFRESHED_SUBJECT}-${installed}`,
      scope: "workspace/den-server",
      text: asks
        ? `Restarted for Den ${installed}'s tools: ${ids || "none"}. Needs an answer: ${asks}`
        : `Restarted for Den ${installed}'s tools: ${ids}`,
      msg: asks
        ? {
            key: "bell.m.agentsRefreshedAsking",
            vars: { ...vars, ids: ids || "–", waiting: asks },
          }
        : { key: "bell.m.agentsRefreshed", vars },
      link: "/agents",
    });
  };
  const look = async (id: string) => {
    const seen = await settledScreen(
      () => (o.readiness ?? ((x) => agentReadiness(d, x)))(id),
      o.readyMs ?? READY_MAX_MS,
      o.pollMs ?? READY_POLL_MS,
    );
    if (seen === "starting") return;
    (seen === "dialog" ? waiting : refreshed).push(id);
    say();
  };
  const tell = (r: RestartOutcome) => {
    o.live.done(r);
    if (r.outcome === "restarted")
      looks.push(look(r.id).finally(() => o.onDone?.(r)));
    else o.onDone?.(r);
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
    await Promise.all(looks);
    return { did: "ran", plan };
  } finally {
    o.live.release(mine);
  }
}
