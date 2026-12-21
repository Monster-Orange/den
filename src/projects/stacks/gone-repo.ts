import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { getReposRoot } from "../../shared/den-config.js";
import type { StackConfig } from "./types.js";

const LOOK_TIMEOUT_MS = 10_000;
const DOWN_TIMEOUT_MS = 100_000;

const stackRepoPath = (s: StackConfig): string =>
  path.join(s.repoPath ?? path.join(getReposRoot(), s.repo), s.dir ?? "");

export function repoDir(s: StackConfig): string {
  const dir = stackRepoPath(s);
  if (!fs.existsSync(dir))
    throw new Error(
      `stack ${s.name}: ${dir} does not exist (clone ${s.repo} first)`,
    );
  return dir;
}

export function downWithoutRepo(
  s: StackConfig,
  project: string,
): (() => void) | null {
  if (fs.existsSync(stackRepoPath(s))) return null;
  const found = spawnSync(
    "docker",
    [
      "ps",
      "-a",
      "--filter",
      `label=com.docker.compose.project=${project}`,
      "--format",
      "{{.Names}}",
    ],
    { encoding: "utf-8", timeout: LOOK_TIMEOUT_MS },
  );
  if (found.error || found.status !== 0)
    throw new Error(
      `stack ${s.name}: ${stackRepoPath(s)} is gone and Docker did not answer`,
    );
  if (!found.stdout.trim()) return () => undefined;
  return () => {
    const down = spawnSync("docker", ["compose", "-p", project, "down"], {
      stdio: "inherit",
      timeout: DOWN_TIMEOUT_MS,
    });
    if (down.error || down.status !== 0)
      throw new Error(`stack ${s.name}: \`compose -p ${project} down\` failed`);
  };
}
