import { spawnSync } from "child_process";
import { AGENT_KEY_REFUSED } from "../shared/agents/agent-commit-env.js";
import type { OnboardCheck } from "./doctor-onboard.js";

function signsItself(dir: string): boolean {
  const r = spawnSync(
    "git",
    ["-C", dir, "config", "--local", "--type=bool", "--get", "commit.gpgsign"],
    { encoding: "utf8", timeout: 10_000 },
  );
  return r.status === 0 && r.stdout.trim() === "true";
}

export function unknownKeyChecks(
  repos: { repo: string; path: string }[],
): OnboardCheck[] {
  const names = new Set<string>();
  for (const r of repos) if (signsItself(r.path)) names.add(r.repo);
  return [...names].map((name) => ({
    id: `agents:commit-key:${name}`,
    status: "warn",
    detail: `${name} signs commits with its own key and agents have none here, so their commits there are refused (${AGENT_KEY_REFUSED})`,
    fix: "set agents.git.signing_key to the agents' SSH key, or turn on commit signing in your git so the next agent start makes one",
  }));
}
