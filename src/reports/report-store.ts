import * as fs from "fs";
import * as path from "path";
import { randomBytes } from "crypto";
import { parse as parseYaml } from "yaml";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { isRepoName } from "../projects/repo-name.js";

export interface FeedbackSettings {
  enabled: boolean;
  maxPerHour: number;
  repos: string[];
  captureSeconds: number;
  myReportsMax: number;
  visibilityCacheHours: number;
  visibilityTimeoutSeconds: number;
  visibilityRetrySeconds: number;
}

export const VISIBILITY_LIMITS = {
  visibility_cache_hours: { min: 0, max: 720, default: 24 },
  visibility_timeout_seconds: { min: 0.5, max: 60, default: 3 },
  visibility_retry_seconds: { min: 0, max: 3600, default: 60 },
} as const;

function inRange(
  v: unknown,
  l: { min: number; max: number; default: number },
): number {
  return typeof v === "number" && Number.isFinite(v) && v >= l.min && v <= l.max
    ? v
    : l.default;
}

export function repoOfUrl(u: unknown): string | null {
  if (typeof u !== "string") return null;
  const m =
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/.exec(
      u.trim(),
    );
  const repo = m ? `${m[1]}/${m[2]}` : null;
  return isRepoName(repo) ? repo : null;
}

export function feedbackSettings(
  pkg: { bugs?: unknown } | null,
  dist: unknown,
  user: unknown,
): FeedbackSettings {
  const obj = (v: unknown): Record<string, unknown> =>
    v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  const d = obj(dist);
  const u = obj(user);
  const bugs = typeof pkg?.bugs === "string" ? pkg.bugs : obj(pkg?.bugs).url;
  const repos: string[] = [];
  const engine = repoOfUrl(bugs);
  if (engine) repos.push(engine);
  if (
    typeof d.repo === "string" &&
    isRepoName(d.repo) &&
    !repos.includes(d.repo)
  )
    repos.push(d.repo);
  const max = u.max_per_hour ?? d.max_per_hour;
  const cap = u.capture_seconds ?? d.capture_seconds;
  const mine = u.my_reports_max ?? d.my_reports_max;
  return {
    enabled: d.enabled !== false && u.enabled !== false,
    maxPerHour:
      typeof max === "number" && Number.isInteger(max) && max >= 1 ? max : 5,
    repos,
    captureSeconds:
      typeof cap === "number" && Number.isFinite(cap) && cap >= 1 ? cap : 15,
    myReportsMax:
      typeof mine === "number" &&
      Number.isInteger(mine) &&
      mine >= 1 &&
      mine <= 100
        ? mine
        : 20,
    visibilityCacheHours: inRange(
      u.visibility_cache_hours ?? d.visibility_cache_hours,
      VISIBILITY_LIMITS.visibility_cache_hours,
    ),
    visibilityTimeoutSeconds: inRange(
      u.visibility_timeout_seconds ?? d.visibility_timeout_seconds,
      VISIBILITY_LIMITS.visibility_timeout_seconds,
    ),
    visibilityRetrySeconds: inRange(
      u.visibility_retry_seconds ?? d.visibility_retry_seconds,
      VISIBILITY_LIMITS.visibility_retry_seconds,
    ),
  };
}

const HOUR = 3_600_000;

export function sentLog(stateDir: string) {
  const file = path.join(stateDir, "reports", "sent.json");
  const read = (): Record<string, number[]> => {
    try {
      const v = JSON.parse(fs.readFileSync(file, "utf-8")) as unknown;
      return v && typeof v === "object" ? (v as Record<string, number[]>) : {};
    } catch {
      return {};
    }
  };
  return {
    recent(who: string, now = Date.now()): number {
      return (read()[who] ?? []).filter((t) => now - t < HOUR).length;
    },
    nextAt(who: string, now = Date.now()): number {
      const r = (read()[who] ?? []).filter((t) => now - t < HOUR).sort();
      return r.length ? r[0] + HOUR : now;
    },
    add(who: string, now = Date.now()): void {
      const all = read();
      for (const k of Object.keys(all))
        all[k] = all[k].filter((t) => now - t < HOUR);
      all[who] = [...(all[who] ?? []), now];
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      writeFileAtomic(file, JSON.stringify(all), { mode: 0o600 });
    },
  };
}

export interface ReportDraft {
  id: string;
  by: string;
  savedAt: string;
  kind: string;
  title: string;
  description: string;
  sections: Record<string, boolean>;
  redact: boolean;
  repo?: string;
  shot?: string;
}

export function draftStore(stateDir: string) {
  const dir = path.join(stateDir, "reports", "drafts");
  const fileOf = (id: string) => {
    if (!/^[a-f0-9]{16}$/.test(id)) throw new Error("no such draft");
    return path.join(dir, `${id}.json`);
  };
  return {
    list(): ReportDraft[] {
      let names: string[];
      try {
        names = fs.readdirSync(dir).filter((n) => n.endsWith(".json"));
      } catch {
        return [];
      }
      const out: ReportDraft[] = [];
      for (const n of names)
        try {
          out.push(JSON.parse(fs.readFileSync(path.join(dir, n), "utf-8")));
        } catch {
          /* empty */
        }
      return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    },
    get(id: string): ReportDraft | null {
      try {
        return JSON.parse(fs.readFileSync(fileOf(id), "utf-8")) as ReportDraft;
      } catch {
        return null;
      }
    },
    save(
      d: Omit<ReportDraft, "id" | "savedAt"> & { id?: string },
    ): ReportDraft {
      const id = d.id ?? randomBytes(8).toString("hex");
      const rec: ReportDraft = { ...d, id, savedAt: new Date().toISOString() };
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileAtomic(fileOf(id), JSON.stringify(rec), { mode: 0o600 });
      return rec;
    },
    remove(id: string): boolean {
      try {
        fs.unlinkSync(fileOf(id));
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function readFeedbackSettings(
  engineRoot: string,
  distConfigFile: string,
  user: unknown,
): FeedbackSettings {
  let pkg: { bugs?: unknown } | null = null;
  try {
    pkg = JSON.parse(
      fs.readFileSync(path.join(engineRoot, "package.json"), "utf-8"),
    ) as { bugs?: unknown };
  } catch {
    /* empty */
  }
  let dist: unknown = undefined;
  try {
    const raw = parseYaml(fs.readFileSync(distConfigFile, "utf-8")) as {
      feedback?: unknown;
    } | null;
    dist = raw?.feedback;
  } catch {
    /* empty */
  }
  return feedbackSettings(pkg, dist, user);
}
