import { arr, obj, type RepoRead, type SourceAnswer } from "./steps.js";

export const RELEASE_REPO = "Monster-Orange/den";
export const NPM_PACKAGE = "@monster-orange/den";
export const NPM_URL = `https://registry.npmjs.org/${NPM_PACKAGE.replace("/", "%2f")}`;
const BED_CONTEXT = "release/bed";
const RELEASE_WORKFLOW = ".github/workflows/release.yml";
const DEV_TAG = /^v(\d+\.\d+\.\d+)-dev\.\d+$/;

export type NpmFetch = (
  url: string,
  etag?: string,
) => Promise<{ status: number; etag: string | null; body: unknown }>;

export interface NpmInfo {
  latest: string;
  published: Record<string, number>;
}

const time = (v: unknown): number => Date.parse(String(v ?? ""));

export function makeNpmReader(
  fetchNpm: NpmFetch,
): () => Promise<NpmInfo | null> {
  let cached: { etag: string; info: NpmInfo } | undefined;
  return async () => {
    try {
      const r = await fetchNpm(NPM_URL, cached?.etag);
      if (r.status === 304 && cached) return cached.info;
      const body = obj(r.body);
      if (r.status !== 200 || !body) return null;
      const latest = obj(body["dist-tags"])?.latest;
      const times = obj(body.time);
      if (typeof latest !== "string" || !times) return null;
      const published: Record<string, number> = {};
      for (const [v, t] of Object.entries(times))
        if (Number.isFinite(time(t))) published[v] = time(t);
      const info = { latest, published };
      if (r.etag) cached = { etag: r.etag, info };
      return info;
    } catch {
      return null;
    }
  };
}

interface DevTag {
  name: string;
  version: string;
  since: number;
  bed: { state: string; at: number } | null;
}

function devTag(
  repository: Record<string, unknown>,
): DevTag | null | "unknown" {
  const refs = obj(repository.refs);
  if (!refs || !Array.isArray(refs.nodes)) return "unknown";
  const node = obj(refs.nodes[0]);
  const m = DEV_TAG.exec(String(node?.name ?? ""));
  if (!node || !m) return null;
  const target = obj(node.target);
  const annotated = obj(target?.tagger);
  const commit = annotated ? obj(target?.target) : target;
  const since = time(annotated ? annotated.date : target?.committedDate);
  if (!commit || !Number.isFinite(since)) return "unknown";
  const verdict = arr(obj(commit.status)?.contexts)
    .map(obj)
    .find((c) => c?.context === BED_CONTEXT);
  const at = time(verdict?.createdAt);
  return {
    name: String(node.name),
    version: m[1],
    since,
    bed: verdict
      ? { state: String(verdict.state), at: Number.isFinite(at) ? at : since }
      : null,
  };
}

interface ReleaseRun {
  at: number;
  conclusion: string | null;
}

function newestRun(
  repository: Record<string, unknown>,
): ReleaseRun | null | "unknown" {
  const suites = obj(
    obj(obj(repository.defaultBranchRef)?.target)?.checkSuites,
  );
  if (!suites || !Array.isArray(suites.nodes)) return "unknown";
  let best: ReleaseRun | null = null;
  for (const raw of suites.nodes) {
    const s = obj(raw);
    if (obj(obj(s?.workflowRun)?.file)?.path !== RELEASE_WORKFLOW) continue;
    const at = time(s?.createdAt);
    if (!Number.isFinite(at)) continue;
    if (!best || at > best.at)
      best = {
        at: s?.status === "COMPLETED" ? time(s?.updatedAt) || at : at,
        conclusion: typeof s?.conclusion === "string" ? s.conclusion : null,
      };
  }
  return best;
}

type Read = RepoRead;

export interface ReleaseSources {
  dev_tag_no_verdict: () => Promise<SourceAnswer>;
  bed_pass_no_promote: () => Promise<SourceAnswer>;
  promote_no_npm: () => Promise<SourceAnswer>;
}

export function releaseSources(o: {
  reads: Read[];
  npm: () => Promise<NpmInfo | null>;
}): ReleaseSources {
  const each = async (
    pick: (r: Record<string, unknown>) => Promise<SourceAnswer> | SourceAnswer,
  ): Promise<SourceAnswer> => {
    if (!o.reads.length) return { ok: false };
    const facts = [];
    for (const read of o.reads) {
      const repository = await read();
      if (!repository) return { ok: false };
      const a = await pick(repository);
      if (!a.ok) return a;
      facts.push(...a.facts);
    }
    return { ok: true, facts };
  };
  const none: SourceAnswer = { ok: true, facts: [] };
  const owner = "the release lead";
  return {
    dev_tag_no_verdict: () =>
      each((r) => {
        const t = devTag(r);
        if (t === "unknown") return { ok: false };
        if (
          !t ||
          (t.bed && t.bed.state !== "PENDING" && t.bed.state !== "EXPECTED")
        )
          return none;
        return {
          ok: true,
          facts: [
            {
              id: t.name,
              owner,
              since: t.since,
              line: `gh api repos/${RELEASE_REPO}/commits/${t.name}/status`,
            },
          ],
        };
      }),
    bed_pass_no_promote: () =>
      each((r) => {
        const t = devTag(r);
        const run = newestRun(r);
        if (t === "unknown" || run === "unknown") return { ok: false };
        if (!t || t.bed?.state !== "SUCCESS") return none;
        if (run && run.at >= t.bed.at) return none;
        return {
          ok: true,
          facts: [
            {
              id: t.name,
              owner,
              since: t.bed.at,
              line: `gh workflow run release.yml -f promote=<the ${t.version} version commit>`,
            },
          ],
        };
      }),
    promote_no_npm: () =>
      each(async (r) => {
        const t = devTag(r);
        const run = newestRun(r);
        if (t === "unknown" || run === "unknown") return { ok: false };
        if (!t?.bed || t.bed.state !== "SUCCESS") return none;
        if (!run || run.conclusion !== "SUCCESS" || run.at < t.bed.at)
          return none;
        const npm = await o.npm();
        if (!npm) return { ok: false };
        if (npm.published[t.version] !== undefined) return none;
        return {
          ok: true,
          facts: [
            {
              id: t.version,
              owner,
              since: run.at,
              line: `npm view ${NPM_PACKAGE} dist-tags.latest (npm has ${npm.latest}, not ${t.version})`,
            },
          ],
        };
      }),
  };
}
