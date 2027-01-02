import type { OnboardCheck } from "../../doctor/doctor-onboard.js";
import { failedRepos, readManagedCounts } from "./managed-counts.js";
import {
  agentsWho,
  projectRepoList,
  type AgentsWho,
} from "./managed-run.js";

export function managedFilesDoctor(
  stateDir: string,
  o: {
    who?: () => AgentsWho | null;
    repos?: () => string[];
  } = {},
): {
  lines: string[];
  checks: OnboardCheck[];
} {
  const f = readManagedCounts(stateDir);
  const lines: string[] = [];
  const checks: OnboardCheck[] = [];
  const inUse = (o.repos ?? (() => projectRepoList().map((r) => r.repo)))();
  const lacking = f?.missing ?? 0;
  if (inUse.length > 0 && lacking > 0 && !(o.who ?? agentsWho)()) {
    const detail =
      "Den opens no managed files PRs: no agents' signing key. Set agents.git.signing_key (an SSH key with no passphrase), or turn on commit signing in your git so Den makes the agents' own key; agents.git.name and agents.git.email name the author";
    checks.push({
      id: "managed-files:identity",
      status: "warn",
      detail,
    } as OnboardCheck);
    lines.push(`⚠ managed files: ${detail}`);
  }
  for (const [name, p] of Object.entries(f?.projects ?? {})) {
    const notes = [...(p.status === "ok" ? [] : p.lines), ...(p.info ?? [])];
    checks.push({
      id: `managed-files:${name}`,
      status: p.status,
      detail: p.detail,
      notes: notes.length ? notes : undefined,
    } as OnboardCheck);
    lines.push(
      `${p.status === "ok" ? "✓" : "⚠"} ${name}: managed files ${p.detail}`,
      ...notes.map((l) => `    ${l}`),
    );
  }
  for (const r of failedRepos(stateDir))
    lines.push(`⚠ ${r}: Den could not open its managed files PR; it tries again once a day`);
  return { lines, checks };
}
