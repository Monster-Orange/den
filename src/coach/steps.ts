import type { GhGraphql } from "../github/watch/gh-http.js";
import { isRepoName } from "../projects/repo-name.js";
import type { ReleaseStep, ReleaseStepCode } from "./stuck.js";

export interface StepFact {
  id: string;
  owner: string;
  since: number;
  line: string;
}

export type SourceAnswer = { ok: true; facts: StepFact[] } | { ok: false };

export type StepSources = Record<ReleaseStepCode, () => Promise<SourceAnswer>>;

export interface CollectedSteps {
  steps: ReleaseStep[];
  unknown: ReleaseStepCode[];
}

const SOURCE_CODES: readonly ReleaseStepCode[] = [
  "pr_unmerged",
  "dev_tag_no_verdict",
  "bed_pass_no_promote",
  "promote_no_npm",
  "agent_waiting",
];

export const NO_SOURCE: () => Promise<SourceAnswer> = async () => ({
  ok: false,
});

export async function collectSteps(
  sources: StepSources,
  backup: string,
): Promise<CollectedSteps> {
  const steps: ReleaseStep[] = [];
  const unknown: ReleaseStepCode[] = [];
  const answers = await Promise.all(
    SOURCE_CODES.map(async (code) => {
      try {
        return [code, await sources[code]()] as const;
      } catch {
        return [code, { ok: false } as SourceAnswer] as const;
      }
    }),
  );
  const owned = new Set<string>();
  for (const [code, a] of answers) {
    if (code === "agent_waiting") continue;
    if (!a.ok) {
      unknown.push(code);
      continue;
    }
    for (const f of a.facts) {
      owned.add(f.owner);
      steps.push({ code, ...f, backup });
    }
  }
  for (const [code, a] of answers) {
    if (code !== "agent_waiting") continue;
    if (!a.ok) {
      unknown.push(code);
      continue;
    }
    for (const f of a.facts)
      if (owned.has(f.owner)) steps.push({ code, ...f, backup });
  }
  return { steps, unknown };
}

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export const PR_PAGE = 50;
export const OK_ASSOCIATIONS: readonly string[] = [
  "OWNER",
  "MEMBER",
  "COLLABORATOR",
];
const OK_FIRST_LINE = /^Reviewer OK: ([0-9a-f]{40})$/;

export function reviewOkNamesHead(body: string, head: string): boolean {
  const m = OK_FIRST_LINE.exec(body.split(/\r?\n/, 1)[0].trim());
  return !!m && m[1] === head.toLowerCase();
}

export function prQuery(repo: string, base: string): string {
  const [owner, name] = repo.split("/");
  return `query{repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){pullRequests(states:OPEN,baseRefName:${JSON.stringify(base)},first:${PR_PAGE}){nodes{number headRefOid author{login} comments(last:30){nodes{body createdAt authorAssociation}} commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{__typename ... on CheckRun{name conclusion completedAt}}}}}}}}}}}`;
}

export function githubPrSource(o: {
  query: GhGraphql;
  repo: string;
  base: string;
  mayCall: () => boolean;
  checkName?: string;
}): () => Promise<SourceAnswer> {
  const check = o.checkName ?? "ci-ok";
  return async () => {
    if (!isRepoName(o.repo) || !o.mayCall()) return { ok: false };
    const r = await o.query(prQuery(o.repo, o.base));
    const body = obj(r.body);
    const nodes = obj(obj(obj(body?.data)?.repository)?.pullRequests)?.nodes;
    if (r.status !== 200 || body?.errors || !Array.isArray(nodes))
      return { ok: false };
    const facts: StepFact[] = [];
    for (const raw of nodes) {
      const pr = obj(raw);
      const number = Number(pr?.number);
      const head = typeof pr?.headRefOid === "string" ? pr.headRefOid : "";
      if (!pr || !number || !head) continue;
      const oked = arr(obj(pr.comments)?.nodes)
        .map(obj)
        .filter(
          (c) =>
            c &&
            OK_ASSOCIATIONS.includes(String(c.authorAssociation)) &&
            reviewOkNamesHead(String(c.body ?? ""), head),
        )
        .map((c) => Date.parse(String(c?.createdAt ?? "")))
        .filter((t) => Number.isFinite(t));
      const last = obj(arr(obj(pr.commits)?.nodes)[0]);
      const ctx = arr(
        obj(obj(obj(last?.commit)?.statusCheckRollup)?.contexts)?.nodes,
      ).map(obj);
      const green = ctx.filter(
        (c) => c?.name === check && c?.conclusion === "SUCCESS",
      );
      if (!oked.length || !green.length) continue;
      const done = ctx
        .map((c) => Date.parse(String(c?.completedAt ?? "")))
        .filter((t) => Number.isFinite(t));
      facts.push({
        id: String(number),
        owner: String(obj(pr.author)?.login ?? "unknown"),
        since: Math.max(...oked, ...done),
        line: `gh pr merge ${number} --auto --merge`,
      });
    }
    return { ok: true, facts };
  };
}
