import { execFile } from "child_process";
import { promisify } from "util";
import type { GhGraphql, GhResponse } from "../../github/watch/gh-http.js";
import type { ReleaseFail, RepoReleases, RepoReleaseRead } from "./types.js";

export interface ReleaseRepo {
  repo: string;
  projects: string[];
  clone?: string;
}

export interface ReadReleasesOptions {
  repos: ReleaseRepo[];
  since: number;
  query: GhGraphql;
  mayCall: () => boolean;
}

interface Published {
  tag: string;
  at: number;
}

const PAGE = 50;
const PAGES_MAX = 10;
const git = promisify(execFile);

const releasesQuery = (repo: string, after: string | null) => {
  const [owner, name] = repo.split("/");
  return `query{repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){releases(first:${PAGE},orderBy:{field:CREATED_AT,direction:DESC}${after ? `,after:${JSON.stringify(after)}` : ""}){nodes{tagName publishedAt isDraft isPrerelease} pageInfo{hasNextPage endCursor}}}}`;
};

interface Page {
  nodes: {
    tagName: string;
    publishedAt: string | null;
    isDraft: boolean;
    isPrerelease: boolean;
  }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

interface Body {
  data?: { repository?: { releases?: Page } | null };
  errors?: { type?: string }[];
}

function whyNot(r: GhResponse): ReleaseFail {
  const error = r.error ?? "";
  if (r.status === 401 || /gh auth login/i.test(error)) return "signin";
  if (r.headers["x-ratelimit-remaining"] === "0") return "budget";
  const refused = (r.body as Body | null)?.errors?.some(
    (e) => e.type === "NOT_FOUND" || e.type === "FORBIDDEN",
  );
  if (r.status === 403 || r.status === 404 || refused) return "access";
  if (
    r.status === 0 &&
    /connect|network|resolve|timed? ?out|dial|offline/i.test(error)
  )
    return "offline";
  return "unknown";
}

async function published(
  o: ReadReleasesOptions,
  repo: string,
): Promise<Published[] | ReleaseFail> {
  const out: Published[] = [];
  let after: string | null = null;
  for (let i = 0; i < PAGES_MAX; i++) {
    if (!o.mayCall()) return "budget";
    const r = await o.query(releasesQuery(repo, after));
    const body = r.body as Body | null;
    const page = body?.data?.repository?.releases;
    if (r.status !== 200 || body?.errors || !page) return whyNot(r);
    for (const n of page.nodes)
      if (!n.isDraft && !n.isPrerelease && n.publishedAt)
        out.push({ tag: n.tagName, at: Date.parse(n.publishedAt) });
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    if (!after || out.some((x) => x.at < o.since))
      return out.sort((a, b) => b.at - a.at);
  }
  return "unknown";
}

async function firstCommit(
  clone: string,
  from: string,
  to: string,
): Promise<number | undefined> {
  try {
    const { stdout } = await git(
      "git",
      ["log", "--format=%at", `refs/tags/${from}..refs/tags/${to}`, "--"],
      { cwd: clone, maxBuffer: 16 * 1024 * 1024 },
    );
    const times = stdout.split("\n").filter(Boolean).map(Number);
    return times.length
      ? times.reduce((a, b) => Math.min(a, b)) * 1000
      : undefined;
  } catch {
    return undefined;
  }
}

async function readRepo(
  o: ReadReleasesOptions,
  { repo, projects, clone }: ReleaseRepo,
): Promise<RepoReleaseRead> {
  const list = await published(o, repo).catch(() => "unknown" as const);
  if (typeof list === "string") return { projects, failed: list };
  const releases = [];
  for (const [i, r] of list.entries()) {
    const before = list[i + 1];
    const first =
      clone && before && r.at >= o.since
        ? await firstCommit(clone, before.tag, r.tag)
        : undefined;
    releases.push({
      at: r.at,
      ...(first !== undefined && first <= r.at ? { lead: r.at - first } : {}),
    });
  }
  return { projects, releases };
}

export async function readReleases(
  o: ReadReleasesOptions,
): Promise<RepoReleases> {
  const out: RepoReleases = {};
  for (const repo of o.repos) out[repo.repo] = await readRepo(o, repo);
  return out;
}
