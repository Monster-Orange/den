import type { GhGet } from "../github/watch/gh-http.js";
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

const MAX_PRS = 20;
const OK_COMMENT = /^Reviewer OK: ([0-9a-f]{7,64})\b/im;

export function githubPrSource(o: {
  get: GhGet;
  repo: string;
  base: string;
  mayCall: () => boolean;
  checkName?: string;
}): () => Promise<SourceAnswer> {
  const check = o.checkName ?? "ci-ok";
  return async () => {
    if (!o.mayCall()) return { ok: false };
    const list = await o.get(
      `/repos/${o.repo}/pulls?state=open&base=${encodeURIComponent(o.base)}&per_page=${MAX_PRS}`,
    );
    if (list.status !== 200 || !Array.isArray(list.body)) return { ok: false };
    const facts: StepFact[] = [];
    for (const raw of list.body.slice(0, MAX_PRS)) {
      const pr = obj(raw);
      const head = obj(pr?.head);
      const number = Number(pr?.number);
      const sha = typeof head?.sha === "string" ? head.sha : "";
      if (!pr || !number || !sha) continue;
      if (!o.mayCall()) return { ok: false };
      const comments = await o.get(
        `/repos/${o.repo}/issues/${number}/comments?per_page=100`,
      );
      const runs = await o.get(
        `/repos/${o.repo}/commits/${sha}/check-runs?per_page=100`,
      );
      if (
        comments.status !== 200 ||
        runs.status !== 200 ||
        !Array.isArray(comments.body)
      )
        return { ok: false };
      const oked = comments.body
        .map((c) => obj(c))
        .filter((c) => {
          const m = OK_COMMENT.exec(String(c?.body ?? ""));
          return !!m && sha.startsWith(m[1].toLowerCase());
        })
        .map((c) => Date.parse(String(c?.created_at ?? "")))
        .filter((t) => Number.isFinite(t));
      const checks = obj(runs.body)?.check_runs;
      const green =
        Array.isArray(checks) &&
        checks.some((r) => {
          const c = obj(r);
          return c?.name === check && c?.conclusion === "success";
        });
      if (!oked.length || !green) continue;
      const done = Array.isArray(checks)
        ? checks
            .map((r) => Date.parse(String(obj(r)?.completed_at ?? "")))
            .filter((t) => Number.isFinite(t))
        : [];
      const user = obj(pr.user);
      facts.push({
        id: String(number),
        owner: typeof user?.login === "string" ? user.login : "unknown",
        since: Math.max(...oked, ...done),
        line: `gh pr merge ${number} --auto --merge`,
      });
    }
    return { ok: true, facts };
  };
}
