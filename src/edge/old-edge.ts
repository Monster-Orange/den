import { assertNotAdopted } from "./adopted-guard.js";
import { readEdgeConfig } from "./config.js";
import { sh } from "./exec.js";
import { runEdgeUp } from "./up.js";

export async function takeOverOldEdge(
  container: string,
  log: (line: string) => void,
): Promise<void> {
  assertNotAdopted(readEdgeConfig().stateDir);
  const r = sh("docker", ["stop", container]);
  if (r.code !== 0) throw new Error(r.err || `docker stop ${container} failed`);
  await runEdgeUp({ log });
}
