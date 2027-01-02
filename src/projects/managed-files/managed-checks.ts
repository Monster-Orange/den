import type { OnboardCheck } from "../../doctor/doctor-onboard.js";
import {
  NO_RUNNER,
  checkRepo,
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
): { lines: string[]; check: OnboardCheck; counts: ManagedCounts } {
  const off = g.checks.filter((c) => c.problems.length > 0);
  const counts = { missing: off.length, stale: g.stale.length };
  const lines = [
    ...off.map(
      (c) =>
        `${c.repo}: ${c.problems.map((p) => `${p.path.split("/").pop()} ${p.state} on ${p.branch}`).join(", ")}${c.openPr ? ` (PR ${c.openPr} open)` : ""}${c.needsRunner ? ` (${NO_RUNNER})` : ""}`,
    ),
    ...g.stale.map(
      (s) => `${s.repo}: PR ${s.pr} merged, issue ${s.issue} still open`,
    ),
    ...g.unread.map((r) => `${r}: not read`),
  ];
  const bad = counts.missing + counts.stale > 0;
  return {
    lines: lines.length ? lines : ["every repo has Den's managed files"],
    counts,
    check: {
      id: `managed-files:${project}`,
      status: bad ? "warn" : "ok",
      detail: bad
        ? `${counts.missing} repos off, ${counts.stale} merged PRs with open issues`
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
    if (c.problems.length > 0 && !c.needsRunner && ring(`managed-files:${c.repo}`)) rung++;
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
