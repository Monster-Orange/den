import { execFile, spawn } from "child_process";
import { scriptEntrypoint } from "../shared/engine.js";
import { NOT_RUNNING_CODE, pendingCopy } from "./live-sync.js";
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

export function edgeIsRunning(container: string): Promise<boolean> {
  return new Promise((resolve) =>
    execFile(
      "docker",
      ["inspect", "-f", "{{.State.Running}}", container],
      { timeout: 5000 },
      (err, out) => resolve(!err && String(out).trim() === "true"),
    ),
  );
}

export function createCopyRetry(
  readConfig: () => EdgeConfig,
  run: RetryRun = runCopyInChild,
  running: (container: string) => Promise<boolean> = edgeIsRunning,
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
    const pending = cfg.managed === false ? null : pendingCopy(cfg.stateDir);
    if (!pending) return "none";
    const container = edgeNames(cfg.org).container;
    busy = true;
    try {
      if (pending.code === NOT_RUNNING_CODE && !(await running(container)))
        return "none";
      await run(container, cfg.stateDir);
    } finally {
      busy = false;
    }
    return "started";
  };
}
