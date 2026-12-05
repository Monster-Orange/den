import type { OnboardCheck } from "../../doctor/doctor-onboard.js";
import { failedRepos, readManagedCounts } from "./managed-counts.js";

export function managedFilesDoctor(stateDir: string): {
  lines: string[];
  checks: OnboardCheck[];
} {
  const f = readManagedCounts(stateDir);
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const [name, p] of Object.entries(f?.projects ?? {})) {
    checks.push({
      id: `managed-files:${name}`,
      status: p.status,
      detail: p.detail,
      notes: p.status === "ok" ? undefined : p.lines,
    } as OnboardCheck);
    lines.push(
      `${p.status === "ok" ? "✓" : "⚠"} ${name}: managed files ${p.detail}`,
      ...(p.status === "ok" ? [] : p.lines.map((l) => `    ${l}`)),
    );
  }
  for (const r of failedRepos(stateDir))
    lines.push(`⚠ ${r}: Den could not open its managed files PR; it tries again once a day`);
  return { lines, checks };
}
