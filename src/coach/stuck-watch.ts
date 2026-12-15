import type { GhGraphql } from "../github/watch/gh-http.js";
import type { NotificationStore } from "../notifications/notifications.js";
import {
  NO_SOURCE,
  collectSteps,
  githubPrSource,
  repoReader,
  type SourceAnswer,
  type StepSources,
} from "./steps.js";
import {
  makeNpmReader,
  releaseSources,
  type NpmFetch,
} from "./release-steps.js";
import { checkStuck, type ReleaseStep } from "./stuck.js";
import { tellOnce } from "./stuck-tell.js";
import type { CoachSettings } from "./settings.js";

export const STUCK_TICK_MS = 5 * 60_000;
export const RELEASE_PR_BASE = "next/queue";
export const STUCK_BACKUP = "the lead agent";

export interface StuckWatchDeps {
  stateDir: string;
  settings: () => CoachSettings;
  repos: () => string[];
  query: GhGraphql;
  mayCall: () => boolean;
  bell: () => Pick<NotificationStore, "add">;
  now?: () => number;
  npm?: NpmFetch;
  tell?: (repo: string, text: string, lead?: string) => Promise<boolean>;
}

export const httpNpm: NpmFetch = async (url, etag) => {
  const r = await fetch(url, {
    headers: etag ? { "if-none-match": etag } : {},
    signal: AbortSignal.timeout(15_000),
  });
  return {
    status: r.status,
    etag: r.headers.get("etag"),
    body: r.status === 200 ? ((await r.json()) as unknown) : null,
  };
};

const npmReaders = new WeakMap<NpmFetch, ReturnType<typeof makeNpmReader>>();
function npmReader(d: StuckWatchDeps) {
  const f = d.npm ?? httpNpm;
  let r = npmReaders.get(f);
  if (!r) npmReaders.set(f, (r = makeNpmReader(f)));
  return r;
}

export async function stuckTick(d: StuckWatchDeps): Promise<{ sent: number }> {
  const s = d.settings();
  if (!s.enabled) return { sent: 0 };
  const reads = new Map(
    [...new Set([...d.repos(), ...s.release_repos])].map((repo) => [
      repo,
      repoReader({
        query: d.query,
        repo,
        base: RELEASE_PR_BASE,
        mayCall: d.mayCall,
      }),
    ]),
  );
  const prs = [...reads].map(([repo, read]) =>
    githubPrSource({
      query: d.query,
      repo,
      base: RELEASE_PR_BASE,
      mayCall: d.mayCall,
      read,
    }),
  );
  const release = releaseSources({
    repos: [...reads].map(([repo, read]) => ({ repo, read })),
    npm: npmReader(d),
  });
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
    ...release,
    agent_waiting: NO_SOURCE,
  };
  const { steps, unknown } = await collectSteps(sources, STUCK_BACKUP);
  const due: ReleaseStep[] = [];
  const r = checkStuck(
    d.stateDir,
    steps,
    { now: (d.now ?? Date.now)(), minutes: s.stuck_minutes, unknown, due },
    d.bell(),
  );
  const tell = d.tell;
  if (tell)
    await tellOnce(d.stateDir, due, (repo, text) =>
      tell(repo, text, s.release_lead),
    );
  return r;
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
