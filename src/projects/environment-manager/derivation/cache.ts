
import * as crypto from "node:crypto";
import * as fs from "fs";
import * as path from "path";
import { getDistRoot } from "../../../shared/paths.js";
import type { DerivedEdge } from "./types.js";
import { repoInputFiles } from "./scan.js";
import { writeFileAtomic } from "../../../shared/atomic-write.js";
import { statSettled } from "../../../shared/stat-settled.js";

const CACHE_VERSION = 3;
const cachePath = () =>
  path.join(getDistRoot(), "config", "local", ".graph-cache.json");

interface CacheEntry {
  fingerprint: string;
  edges: DerivedEdge[];
}

interface CacheFile {
  version: number;
  repos: Record<string, CacheEntry>;
}

export function repoFingerprint(repoPath: string): string {
  const hash = crypto.createHash("sha1");
  const now = Date.now();
  for (const abs of repoInputFiles(repoPath)) {
    try {
      const s = fs.statSync(abs);
      hash.update(`${abs}:${s.mtimeMs}:${s.size}\n`);
      if (!statSettled({ mtimeMs: s.mtimeMs }, now))
        hash.update(`unsettled:${now}:${crypto.randomUUID()}\n`);
    } catch {
      /* empty */
    }
  }
  return hash.digest("hex");
}

export function readGraphCache(): CacheFile {
  try {
    const raw = fs.readFileSync(cachePath(), "utf-8");
    const parsed = JSON.parse(raw) as CacheFile;
    if (parsed.version !== CACHE_VERSION)
      return { version: CACHE_VERSION, repos: {} };
    return parsed;
  } catch {
    return { version: CACHE_VERSION, repos: {} };
  }
}

export function writeGraphCache(cache: CacheFile): void {
  try {
    const dir = path.dirname(cachePath());
    fs.mkdirSync(dir, { recursive: true });
    writeFileAtomic(cachePath(), JSON.stringify(cache));
  } catch {
    /* empty */
  }
}

export function emptyCache(): CacheFile {
  return { version: CACHE_VERSION, repos: {} };
}
