import { spawn } from "child_process";
import { scriptEntrypoint } from "../shared/engine.js";
import { pendingCopy } from "./live-sync.js";
import { edgeNames } from "./render.js";
import type { EdgeConfig } from "./types.js";

export type RetryRun = (container: string, stateDir: string) => Promise<void>;

export function runCopyInChild(
  container: string,
  stateDir: string,
): Promise<void> {
  const { command, args } = scriptEntrypoint("src/edge/live-sync-retry.ts");
  return new Promise((resolve) => {
    const child = spawn(command, [...args, container, stateDir], {
      stdio: "ignore",
    });
    const kill = setTimeout(() => child.kill("SIGKILL"), 90_000);
    child.on("error", () => {
      clearTimeout(kill);
      resolve();
    });
    child.on("exit", () => {
      clearTimeout(kill);
      resolve();
    });
  });
}

export function createCopyRetry(
  readConfig: () => EdgeConfig,
  run: RetryRun = runCopyInChild,
): () => Promise<"started" | "none" | "busy"> {
  let busy = false;
  return async () => {
    if (busy) return "busy";
    let cfg: EdgeConfig;
    try {
      cfg = readConfig();
    } catch {
      return "none";
    }
    if (cfg.managed === false || !pendingCopy(cfg.stateDir)) return "none";
    busy = true;
    try {
      await run(edgeNames(cfg.org).container, cfg.stateDir);
    } finally {
      busy = false;
    }
    return "started";
  };
}
