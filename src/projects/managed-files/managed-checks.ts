import type { OnboardCheck } from "../../doctor/doctor-onboard.js";
import {
  BAD_RUNNER,
  PUBLIC_RUNNER,
  checkRepo,
  runnerBlock,
  staleFixes,
  type ManagedDeps,
  type RepoCheck,
  type StaleFix,
} from "./managed-files.js";

export interface ManagedCounts {
  missing: number;
  stale: number;
}

export interface Gathered {
  checks: RepoCheck[];
  stale: StaleFix[];
  unread: string[];
}

export async function gather(
  repos: readonly string[],
  d: ManagedDeps,
): Promise<Gathered> {
  const checks: RepoCheck[] = [];
  const stale: StaleFix[] = [];
  const unread: string[] = [];
  for (const repo of new Set(repos)) {
    try {
      checks.push(await checkRepo(repo, d));
      stale.push(...(await staleFixes(repo, d)));
    } catch {
      unread.push(repo);
    }
  }
  return { checks, stale, unread };
}

export function rowOf(
  project: string,
  g: Gathered,
): {
  lines: string[];
  info: string[];
  check: OnboardCheck;
  counts: ManagedCounts;
} {
  const off = g.checks.filter((c) => c.problems.length > 0);
  const counts = { missing: off.length, stale: g.stale.length };
  const broken = g.checks.filter(
    (c) => c.runner === "bad" && c.problems.length === 0,
  );
  const lines = [
    ...off.map(
      (c) =>
        `${c.repo}: ${c.problems.map((p) => `${p.path.split("/").pop()} ${p.state} on ${p.branch}`).join(", ")}${c.openPr ? ` (PR ${c.openPr} open)` : ""}${runnerBlock(c) ? ` (${runnerBlock(c)})` : ""}`,
    ),
    ...broken.map((c) => `${c.repo}: ${BAD_RUNNER}`),
    ...g.stale.map(
      (s) => `${s.repo}: PR ${s.pr} merged, issue ${s.issue} still open`,
    ),
    ...g.unread.map((r) => `${r}: not read`),
  ];
  const info = g.checks
    .filter((c) => !c.isPrivate && c.runner === "set")
    .map((c) => `${c.repo}: ${PUBLIC_RUNNER}`);
  const bad = counts.missing + counts.stale + broken.length > 0;
  return {
    lines: lines.length ? lines : ["every repo has Den's managed files"],
    info,
    counts,
    check: {
      id: `managed-files:${project}`,
      status: bad ? "warn" : "ok",
      detail: bad
        ? `${counts.missing} repos off, ${counts.stale} merged PRs with open issues${broken.length ? `, ${broken.length} with a runner variable that can't be read` : ""}`
        : "ok",
    } as OnboardCheck,
  };
}

export async function managedDoctorRow(
  project: string,
  repos: readonly string[],
  d: ManagedDeps,
) {
  return rowOf(project, await gather(repos, d));
}

export function ringFindings(
  g: Gathered,
  ring: (key: string) => boolean,
): number {
  let rung = 0;
  for (const c of g.checks)
    if (c.problems.length > 0 && !runnerBlock(c) && ring(`managed-files:${c.repo}`)) rung++;
  for (const s of g.stale) if (ring(`stale-fix:${s.repo}#${s.issue}`)) rung++;
  return rung;
}

export async function dailyFindings(
  repos: readonly string[],
  d: ManagedDeps,
  ring: (key: string) => boolean,
): Promise<ManagedCounts & { rung: number }> {
  const g = await gather(repos, d);
  const { counts } = rowOf("", g);
  return { ...counts, rung: ringFindings(g, ring) };
}
