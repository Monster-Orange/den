import type { OnboardCheck } from "../../doctor/doctor-onboard.js";
import { readManagedCounts } from "./managed-counts.js";

export function managedFilesDoctor(stateDir: string): {
  lines: string[];
  checks: OnboardCheck[];
} {
  const f = readManagedCounts(stateDir);
  if (!f) return { lines: [], checks: [] };
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  for (const [name, p] of Object.entries(f.projects)) {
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
  return { lines, checks };
}
