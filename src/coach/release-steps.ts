import { arr, obj, type RepoRead, type SourceAnswer } from "./steps.js";

export const npmUrl = (pkg: string) =>
  `https://registry.npmjs.org/${pkg.replace("/", "%2f")}`;
const BED_CONTEXT = "release/bed";
const PROMOTE_CONTEXT = "release/promote";
const PROMOTE_MINUTES = 15;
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
  promote: { state: string; at: number; note: string; url: string } | null;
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
  const contexts = arr(obj(commit.status)?.contexts).map(obj);
  const verdict = contexts.find((c) => c?.context === BED_CONTEXT);
  const at = time(verdict?.createdAt);
  const sent = contexts.find((c) => c?.context === PROMOTE_CONTEXT);
  const sentAt = time(sent?.createdAt);
  return {
    name: String(node.name),
    version: m[1],
    since,
    bed: verdict
      ? { state: String(verdict.state), at: Number.isFinite(at) ? at : since }
      : null,
    promote:
      sent && Number.isFinite(sentAt)
        ? {
            state: String(sent.state),
            at: sentAt,
            note: String(sent.description ?? ""),
            url: String(sent.targetUrl ?? ""),
          }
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
    if (obj(arr(obj(s?.checkRuns)?.nodes)[0])?.conclusion === "SKIPPED")
      continue;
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
  promote_refused: () => Promise<SourceAnswer>;
  promote_no_npm: () => Promise<SourceAnswer>;
}

const NONE: SourceAnswer = { ok: true, facts: [] };
const OWNER = "the release lead";

async function unpromoted(
  r: Record<string, unknown>,
  repo: string,
  readNpm: (pkg: string) => Promise<NpmInfo | null>,
): Promise<SourceAnswer> {
  const t = devTag(r);
  const run = newestRun(r);
  if (t === "unknown" || run === "unknown") return { ok: false };
  if (!t || t.bed?.state !== "SUCCESS") return NONE;
  if (
    run &&
    run.at >= t.bed.at &&
    (run.conclusion === null || run.conclusion === "SUCCESS")
  )
    return NONE;
  const sent = t.promote && t.promote.at >= t.bed.at ? t.promote : null;
  if (sent && sent.state !== "PENDING") return NONE;
  const pkg = packageName(r);
  if (!pkg) return { ok: false };
  const npm = await readNpm(pkg);
  if (!npm) return { ok: false };
  if (npmHasVersion(npm, t.version)) return NONE;
  return {
    ok: true,
    facts: [
      {
        id: t.name,
        owner: OWNER,
        repo,
        minutes: PROMOTE_MINUTES,
        since: sent?.at ?? t.bed.at,
        line: `gh workflow run release.yml -f promote=<the ${t.version} version commit>`,
      },
    ],
  };
}

function refusedPromote(
  r: Record<string, unknown>,
  repo: string,
): SourceAnswer {
  const t = devTag(r);
  if (t === "unknown") return { ok: false };
  if (!t?.promote || !["FAILURE", "ERROR"].includes(t.promote.state))
    return NONE;
  const m = /^step=(.+) code=(\S+)/.exec(t.promote.note);
  return {
    ok: true,
    facts: [
      {
        id: t.name,
        owner: OWNER,
        repo,
        minutes: 0,
        since: t.promote.at,
        line: t.promote.url,
        refused: { step: m?.[1] ?? "promote", code: m?.[2] ?? "unknown" },
      },
    ],
  };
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
  return {
    dev_tag_no_verdict: () =>
      each((r, repo) => {
        const t = devTag(r);
        if (t === "unknown") return { ok: false };
        if (
          !t ||
          (t.bed && t.bed.state !== "PENDING" && t.bed.state !== "EXPECTED")
        )
          return NONE;
        return {
          ok: true,
          facts: [
            {
              id: t.name,
              owner: OWNER,
              since: t.since,
              line: `gh api repos/${repo}/commits/${t.name}/status`,
            },
          ],
        };
      }),
    bed_pass_no_promote: () => each((r, repo) => unpromoted(r, repo, o.npm)),
    promote_refused: () => each(refusedPromote),
    promote_no_npm: () =>
      each(async (r) => {
        const t = devTag(r);
        const run = newestRun(r);
        if (t === "unknown" || run === "unknown") return { ok: false };
        if (!t?.bed || t.bed.state !== "SUCCESS") return NONE;
        if (!run || run.conclusion !== "SUCCESS" || run.at < t.bed.at)
          return NONE;
        const pkg = packageName(r);
        if (!pkg) return { ok: false };
        const npm = await o.npm(pkg);
        if (!npm) return { ok: false };
        if (npmHasVersion(npm, t.version)) return NONE;
        return {
          ok: true,
          facts: [
            {
              id: t.version,
              owner: OWNER,
              since: run.at,
              line: `npm view ${pkg} dist-tags.latest (npm has ${npm.latest}, not ${t.version})`,
            },
          ],
        };
      }),
  };
}
