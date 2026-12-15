import { featuresOf } from "../shared/features.js";
import { hubCall, HubCallError } from "./hub.js";
import { keep, readSent, type Sent } from "./hub-shipped-record.js";

export interface WatchedProduct {
  product: string;
  repo: string;
  tags: string;
}

export const OWN_PRODUCT: WatchedProduct = {
  product: "Den",
  repo: "Monster-Orange/den",
  tags: "v*",
};

export interface ShippedDeps {
  stateDir: string;
  config: () => { features?: unknown; release?: unknown };
  lead: () => boolean;
  held: () => Set<string>;
  hub: () => Promise<{ url: string; token: string } | null>;
  gh: (
    args: string[],
  ) => Promise<{ code: number; stdout: string; stderr: string }>;
  now?: () => number;
  log: (line: string) => void;
}

interface Release {
  tag_name: string;
  published_at: string;
  draft?: boolean;
  prerelease?: boolean;
}

const RETRY_MS = 10 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const REPO = /^[\w.-]+\/[\w.-]+$/;
const CLOSES =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+([\w.-]+\/[\w.-]+)?#(\d+)/gi;

export function watchedProducts(release: unknown): WatchedProduct[] {
  const raw = (release as { watch?: unknown } | null | undefined)?.watch;
  if (raw === undefined || raw === null) return [OWN_PRODUCT];
  const bad = () =>
    new Error(
      `release.watch: a list of { product, repo: owner/repo, tags } (got ${JSON.stringify(raw)})`,
    );
  if (!Array.isArray(raw)) throw bad();
  const own = raw.map((e): WatchedProduct => {
    const { product, repo, tags } = (e ?? {}) as Record<string, unknown>;
    if (
      typeof product !== "string" ||
      !product ||
      typeof repo !== "string" ||
      !REPO.test(repo) ||
      typeof tags !== "string" ||
      !tags
    )
      throw bad();
    return { product, repo, tags };
  });
  return own.some((p) => p.repo === OWN_PRODUCT.repo)
    ? own
    : [OWN_PRODUCT, ...own];
}

const matches = (pattern: string, tag: string): boolean =>
  new RegExp(
    `^${pattern
      .split("*")
      .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
  ).test(tag);

async function ghJson<T>(d: ShippedDeps, args: string[]): Promise<T> {
  const r = await d.gh(["api", ...args]);
  if (r.code !== 0) throw new Error(`gh api exited ${r.code}`);
  return JSON.parse(r.stdout) as T;
}

interface Pr {
  merged: boolean;
  body: string;
  closingIssuesReferences: {
    nodes: { number: number; repository: { nameWithOwner: string } }[];
  };
}

async function rangeCommits(
  d: ShippedDeps,
  repo: string,
  from: string,
  to: string,
): Promise<string[]> {
  const shas: string[] = [];
  for (let page = 1; ; page++) {
    const r = await ghJson<{ commits: { sha: string }[] }>(d, [
      `repos/${repo}/compare/${from}...${to}?per_page=100&page=${page}`,
    ]);
    shas.push(...r.commits.map((c) => c.sha));
    if (r.commits.length < 100) return shas;
  }
}

async function closedIssues(
  d: ShippedDeps,
  repo: string,
  shas: string[],
): Promise<string[]> {
  const [owner, name] = repo.split("/");
  const closed = new Set<string>();
  for (let i = 0; i < shas.length; i += 50) {
    const objects = shas
      .slice(i, i + 50)
      .map(
        (sha, n) =>
          `c${n}: object(oid: "${sha}") { ... on Commit { associatedPullRequests(first: 5) { nodes { merged body closingIssuesReferences(first: 50) { nodes { number repository { nameWithOwner } } } } } } }`,
      );
    const r = await ghJson<{
      data: {
        repository: Record<
          string,
          { associatedPullRequests?: { nodes: Pr[] } } | null
        >;
      };
    }>(d, [
      "graphql",
      "-f",
      `query=query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${objects.join(" ")} } }`,
      "-f",
      `owner=${owner}`,
      "-f",
      `name=${name}`,
    ]);
    for (const commit of Object.values(r.data.repository))
      for (const pr of commit?.associatedPullRequests?.nodes ?? []) {
        if (!pr.merged) continue;
        for (const m of pr.body.matchAll(CLOSES))
          closed.add(`${m[1] ?? repo}#${m[2]}`);
        for (const n of pr.closingIssuesReferences.nodes)
          closed.add(`${n.repository.nameWithOwner}#${n.number}`);
      }
  }
  return [...closed].sort();
}

async function body(
  d: ShippedDeps,
  p: WatchedProduct,
  release: Release,
  previous: Release | undefined,
) {
  const tag = release.tag_name;
  const commit = await ghJson<{ sha: string }>(d, [
    `repos/${p.repo}/commits/${tag}`,
  ]);
  const shas = previous
    ? await rangeCommits(d, p.repo, previous.tag_name, tag)
    : [];
  return {
    product: p.product,
    version: tag.replace(/^v/, ""),
    build: commit.sha.slice(0, 7),
    date: release.published_at.slice(0, 10),
    closed_issues: await closedIssues(d, p.repo, shas),
  };
}

function failed(e: unknown, before: Sent, now: number): Sent {
  const status = e instanceof HubCallError ? e.status : undefined;
  const kind = e instanceof HubCallError ? e.kind : "unreachable";
  const attempts = before.attempts + 1;
  if (kind === "rejected")
    return { ...before, state: "refused", status: 401, attempts };
  if (status === 409) return { ...before, state: "sent", status, attempts };
  if (status === 404)
    return {
      ...before,
      state: "absent",
      status,
      attempts,
      nextAt: now + DAY_MS,
    };
  if (kind === "unreachable")
    return {
      ...before,
      state: "retry",
      status,
      attempts,
      nextAt: now + Math.min(DAY_MS, RETRY_MS * 2 ** (attempts - 1)),
    };
  const field = (e as HubCallError).body?.field;
  return {
    ...before,
    state: "refused",
    status,
    attempts,
    ...(status === 403 ? { why: "scope" as const } : {}),
    ...(typeof field === "string" ? { field: field.slice(0, 40) } : {}),
  };
}

async function reportProduct(
  d: ShippedDeps,
  p: WatchedProduct,
  hub: { url: string; token: string },
): Promise<void> {
  const releases = (
    await ghJson<Release[]>(d, [`repos/${p.repo}/releases?per_page=100`])
  )
    .filter((r) => !r.draft && !r.prerelease && matches(p.tags, r.tag_name))
    .sort((a, b) => a.published_at.localeCompare(b.published_at));
  const sent = readSent(d.stateDir);
  const keyOf = (r: Release) =>
    `${hub.url}|${p.product}|${r.tag_name.replace(/^v/, "")}`;
  const first = releases.findIndex((r) => sent[keyOf(r)]);
  const from = first < 0 ? releases.length - 1 : first;
  for (let i = Math.max(0, from); i < releases.length; i++) {
    const key = keyOf(releases[i]);
    const now = (d.now ?? Date.now)();
    const before = sent[key];
    if (before?.state === "sent" || before?.state === "refused") continue;
    if (before?.nextAt && now < before.nextAt) continue;
    const payload = await body(d, p, releases[i], releases[i - 1]);
    const entry: Sent = {
      product: p.product,
      version: payload.version,
      hub: hub.url,
      state: "sent",
      attempts: before?.attempts ?? 0,
    };
    try {
      await hubCall(
        `${hub.url.replace(/\/$/, "")}/api/release-shipped`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${hub.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(payload),
        },
        { timeoutMs: 10_000 },
      );
      keep(d.stateDir, key, entry);
    } catch (e) {
      const next = failed(e, entry, now);
      keep(d.stateDir, key, next);
      d.log(
        `release-shipped: ${p.product} ${payload.version} ${next.state} ${next.status ?? ""}`,
      );
    }
  }
}

export async function reportShipped(d: ShippedDeps): Promise<void> {
  const config = d.config();
  if (!featuresOf(config).releases || !d.lead()) return;
  const held = new Set([...d.held()].map((r) => r.toLowerCase()));
  let listed: WatchedProduct[];
  try {
    listed = watchedProducts(config.release);
  } catch (e) {
    d.log(`release-shipped: ${(e as Error).message}`);
    return;
  }
  const watched = listed.filter((p) => held.has(p.repo.toLowerCase()));
  if (!watched.length) return;
  const hub = await d.hub();
  if (!hub) return;
  for (const p of watched)
    await reportProduct(d, p, hub).catch((e: unknown) =>
      d.log(`release-shipped: ${p.product} ${(e as Error).message}`),
    );
}
