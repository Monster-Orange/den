import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import type { GhResult } from "./report-routes.js";

export type RepoVisibility = "public" | "private" | "internal";

interface Entry {
  v: RepoVisibility | null;
  at: number;
  by?: "anon";
}

export type PublicLookup = (
  repo: string,
  timeoutMs: number,
) => Promise<"public" | null>;

export function publicRepoVisibility(
  apiBase: string,
  fetchFn: typeof fetch = fetch,
): PublicLookup {
  return async (repo, timeoutMs) => {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return null;
    try {
      const r = await fetchFn(`${apiBase}/repos/${repo}`, {
        headers: { accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
      });
      if (r.status !== 200) return null;
      const j = (await r.json()) as { private?: unknown };
      return j && j.private === false ? "public" : null;
    } catch {
      return null;
    }
  };
}

const FILE = "report-visibility.json";

export function visibilityOf(stdout: string): RepoVisibility | null {
  let j: unknown;
  try {
    j = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const o = j as { visibility?: unknown; private?: unknown };
  if (
    o.visibility === "public" ||
    o.visibility === "private" ||
    o.visibility === "internal"
  )
    return o.visibility;
  if (o.private === true) return "private";
  if (o.private === false) return "public";
  return null;
}

class Cache {
  private mem = new Map<string, Entry>();
  private running = new Map<string, Promise<Entry>>();
  constructor(private dir: string) {
    try {
      const j = JSON.parse(
        fs.readFileSync(path.join(dir, FILE), "utf-8"),
      ) as Record<string, Entry>;
      for (const [repo, e] of Object.entries(j ?? {}))
        if (e && typeof e.at === "number")
          this.mem.set(repo, {
            v:
              e.v === "public" || e.v === "private" || e.v === "internal"
                ? e.v
                : null,
            at: e.at,
            ...(e.by === "anon" ? { by: "anon" as const } : {}),
          });
    } catch {
      /* empty */
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      writeFileAtomic(
        path.join(this.dir, FILE),
        JSON.stringify(Object.fromEntries(this.mem)),
      );
    } catch {
      /* empty */
    }
  }

  private lookup(
    repo: string,
    gh: ((args: string[]) => Promise<GhResult>) | null,
    anon: PublicLookup | undefined,
    timeoutMs: number,
    now: () => number,
  ): Promise<Entry> {
    const r = this.running.get(repo);
    if (r) return r;
    const p = (async () => {
      let v: RepoVisibility | null = null;
      if (gh)
        try {
          const res = await gh(["api", `repos/${repo}`]);
          if (res.code === 0) v = visibilityOf(res.stdout);
        } catch {
          v = null;
        }
      if (v === null && anon) v = await anon(repo, timeoutMs).catch(() => null);
      const e: Entry = gh ? { v, at: now() } : { v, at: now(), by: "anon" };
      this.mem.set(repo, e);
      this.running.delete(repo);
      this.save();
      return e;
    })();
    this.running.set(repo, p);
    return p;
  }

  async of(
    repos: string[],
    o: {
      gh: ((args: string[]) => Promise<GhResult>) | null;
      anon?: PublicLookup;
      ttlMs: number;
      timeoutMs: number;
      retryMs: number;
      now: () => number;
    },
  ): Promise<Record<string, RepoVisibility | null>> {
    const out: Record<string, RepoVisibility | null> = {};
    await Promise.all(
      repos.map(async (repo) => {
        const e = this.mem.get(repo);
        const stale = !!(e && !e.v && e.by === "anon" && o.gh);
        const keep = e?.v ? o.ttlMs : Math.min(o.ttlMs, o.retryMs);
        if (e && !stale && o.now() - e.at < keep) {
          out[repo] = e.v;
          return;
        }
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<null>((ok) => {
          timer = setTimeout(() => ok(null), o.timeoutMs);
          timer.unref?.();
        });
        const got = await Promise.race([
          this.lookup(repo, o.gh, o.anon, o.timeoutMs, o.now),
          late,
        ]);
        clearTimeout(timer);
        out[repo] = got ? got.v : (e?.v ?? null);
      }),
    );
    return out;
  }
}

const CACHES = new Map<string, Cache>();

export function repoVisibilities(
  stateDir: string,
  repos: string[],
  o: {
    gh: ((args: string[]) => Promise<GhResult>) | null;
    anon?: PublicLookup;
    ttlMs: number;
    timeoutMs: number;
    retryMs: number;
    now?: () => number;
  },
): Promise<Record<string, RepoVisibility | null>> {
  let c = CACHES.get(stateDir);
  if (!c) CACHES.set(stateDir, (c = new Cache(stateDir)));
  return c.of(repos, { ...o, now: o.now ?? Date.now });
}
