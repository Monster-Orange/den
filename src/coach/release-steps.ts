import { arr, obj, type RepoRead, type SourceAnswer } from "./steps.js";

export const npmUrl = (pkg: string) =>
  `https://registry.npmjs.org/${pkg.replace("/", "%2f")}`;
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
): (pkg: string) => Promise<NpmInfo | null> {
  const seen = new Map<string, { etag: string; info: NpmInfo }>();
  return async (pkg) => {
    try {
      const cached = seen.get(pkg);
      const r = await fetchNpm(npmUrl(pkg), cached?.etag);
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
      if (r.etag) seen.set(pkg, { etag: r.etag, info });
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

function packageName(repository: Record<string, unknown>): string | null {
  const text = obj(repository.object)?.text;
  if (typeof text !== "string") return null;
  try {
    const name = obj(JSON.parse(text) as unknown)?.name;
    return typeof name === "string" && name ? name : null;
  } catch {
    return null;
  }
}

const triple = (v: string): number[] | null => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

export function npmHasVersion(npm: NpmInfo, version: string): boolean {
  const want = triple(version);
  if (!want) return npm.published[version] !== undefined;
  return Object.keys(npm.published).some((v) => {
    const have = triple(v);
    if (!have) return false;
    for (let i = 0; i < 3; i++)
      if (have[i] !== want[i]) return have[i] > want[i];
    return true;
  });
}

export interface ReleaseRepo {
  repo: string;
  read: RepoRead;
}

export interface ReleaseSources {
  dev_tag_no_verdict: () => Promise<SourceAnswer>;
  bed_pass_no_promote: () => Promise<SourceAnswer>;
  promote_no_npm: () => Promise<SourceAnswer>;
}

export function releaseSources(o: {
  repos: ReleaseRepo[];
  npm: (pkg: string) => Promise<NpmInfo | null>;
}): ReleaseSources {
  const each = async (
    pick: (
      r: Record<string, unknown>,
      repo: string,
    ) => Promise<SourceAnswer> | SourceAnswer,
  ): Promise<SourceAnswer> => {
    if (!o.repos.length) return { ok: false };
    const facts = [];
    for (const { repo, read } of o.repos) {
      const repository = await read();
      if (!repository) return { ok: false };
      const a = await pick(repository, repo);
      if (!a.ok) return a;
      facts.push(...a.facts);
    }
    return { ok: true, facts };
  };
  const none: SourceAnswer = { ok: true, facts: [] };
  const owner = "the release lead";
  return {
    dev_tag_no_verdict: () =>
      each((r, repo) => {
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
              line: `gh api repos/${repo}/commits/${t.name}/status`,
            },
          ],
        };
      }),
    bed_pass_no_promote: () =>
      each(async (r) => {
        const t = devTag(r);
        const run = newestRun(r);
        if (t === "unknown" || run === "unknown") return { ok: false };
        if (!t || t.bed?.state !== "SUCCESS") return none;
        if (run?.conclusion === "SUCCESS" && run.at >= t.bed.at) return none;
        const pkg = packageName(r);
        if (!pkg) return { ok: false };
        const npm = await o.npm(pkg);
        if (!npm) return { ok: false };
        if (npmHasVersion(npm, t.version)) return none;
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
        const pkg = packageName(r);
        if (!pkg) return { ok: false };
        const npm = await o.npm(pkg);
        if (!npm) return { ok: false };
        if (npmHasVersion(npm, t.version)) return none;
        return {
          ok: true,
          facts: [
            {
              id: t.version,
              owner,
              since: run.at,
              line: `npm view ${pkg} dist-tags.latest (npm has ${npm.latest}, not ${t.version})`,
            },
          ],
        };
      }),
  };
}
