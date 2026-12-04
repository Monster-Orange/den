import type { GhGet } from "../github/watch/gh-http.js";
import type { NotificationStore } from "../notifications/notifications.js";
import {
  NO_SOURCE,
  collectSteps,
  githubPrSource,
  type SourceAnswer,
  type StepSources,
} from "./steps.js";
import { checkStuck } from "./stuck.js";
import type { CoachSettings } from "./settings.js";

export const STUCK_TICK_MS = 5 * 60_000;
export const RELEASE_PR_BASE = "next/queue";
export const STUCK_BACKUP = "the lead agent";

export interface StuckWatchDeps {
  stateDir: string;
  settings: () => CoachSettings;
  repos: () => string[];
  get: GhGet;
  mayCall: () => boolean;
  bell: () => Pick<NotificationStore, "add">;
  now?: () => number;
}

export async function stuckTick(d: StuckWatchDeps): Promise<{ sent: number }> {
  const s = d.settings();
  if (!s.enabled) return { sent: 0 };
  const prs = d.repos().map((repo) =>
    githubPrSource({
      get: d.get,
      repo,
      base: RELEASE_PR_BASE,
      mayCall: d.mayCall,
    }),
  );
  const pr_unmerged = async (): Promise<SourceAnswer> => {
    const facts = [];
    for (const read of prs) {
      const a = await read();
      if (!a.ok) return a;
      facts.push(...a.facts);
    }
    return prs.length ? { ok: true, facts } : { ok: false };
  };
  const sources: StepSources = {
    pr_unmerged,
    dev_tag_no_verdict: NO_SOURCE,
    bed_pass_no_promote: NO_SOURCE,
    promote_no_npm: NO_SOURCE,
    agent_waiting: NO_SOURCE,
  };
  const { steps } = await collectSteps(sources, STUCK_BACKUP);
  return checkStuck(
    d.stateDir,
    steps,
    { now: (d.now ?? Date.now)(), minutes: s.stuck_minutes },
    d.bell(),
  );
}

export function startStuckWatch(d: StuckWatchDeps): () => void {
  let busy = false;
  const t = setInterval(() => {
    if (busy) return;
    busy = true;
    stuckTick(d)
      .catch(() => undefined)
      .finally(() => {
        busy = false;
      });
  }, STUCK_TICK_MS);
  t.unref();
  return () => clearInterval(t);
}
