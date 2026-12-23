import { execFile, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { scriptEntrypoint } from "../shared/engine.js";
import { adoptedMark } from "./adopted-guard.js";
import {
  NOT_RUNNING_CODE,
  copiedSignature,
  forgetCopied,
  pendingCopy,
  routeSignature,
} from "./live-sync.js";
import { edgeNames } from "./render.js";
import type { EdgeConfig } from "./types.js";

export type RetryRun = (
  container: string,
  stateDir: string,
  requireLabel: boolean,
) => Promise<void>;

const PENDING_EVERY_MS = 30_000;

export function runCopyInChild(
  container: string,
  stateDir: string,
  requireLabel = false,
): Promise<void> {
  const { command, args } = scriptEntrypoint("src/edge/live-sync-retry.ts");
  return new Promise((resolve) => {
    const child = spawn(
      command,
      [...args, container, stateDir, requireLabel ? "label" : "any"],
      { stdio: "ignore" },
    );
    const kill = setTimeout(() => child.kill("SIGKILL"), 90_000);
    const done = () => {
      clearTimeout(kill);
      resolve();
    };
    child.on("error", done);
    child.on("exit", done);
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

function succeeded(step: () => void): boolean {
  try {
    step();
    return true;
  } catch {
    return false;
  }
}

export function createCopyRetry(
  readConfig: () => EdgeConfig,
  run: RetryRun = runCopyInChild,
  running: (container: string) => Promise<boolean> = edgeIsRunning,
  now: () => number = Date.now,
  restore: () => void = () => undefined,
): () => Promise<"started" | "none" | "busy"> {
  let busy = false;
  let wasAdopted = false;
  let restoreDue = false;
  let lastRestore = -Infinity;
  let lastPending = -Infinity;
  return async () => {
    if (busy) return "busy";
    let cfg: EdgeConfig;
    try {
      cfg = readConfig();
    } catch {
      return "none";
    }
    if (adoptedMark(cfg.stateDir)) {
      wasAdopted = true;
      return "none";
    }
    if (wasAdopted) {
      wasAdopted = false;
      restoreDue = true;
      lastRestore = -Infinity;
      forgetCopied(cfg.stateDir);
    }
    if (restoreDue && now() - lastRestore >= PENDING_EVERY_MS) {
      lastRestore = now();
      restoreDue = !succeeded(restore);
    }
    if (!fs.existsSync(path.join(cfg.stateDir, "dynamic"))) return "none";
    const container = edgeNames(cfg.org).container;
    const label = cfg.managed === false;
    const pending = pendingCopy(cfg.stateDir);
    const changed =
      routeSignature(cfg.stateDir) !== copiedSignature(cfg.stateDir);
    if (!changed && (!pending || now() - lastPending < PENDING_EVERY_MS))
      return "none";
    busy = true;
    try {
      if (
        !changed &&
        pending?.code === NOT_RUNNING_CODE &&
        !(await running(container))
      )
        return "none";
      if (!changed) lastPending = now();
      await run(container, cfg.stateDir, label);
    } finally {
      busy = false;
    }
    return "started";
  };
}

export function startCopyRetry(
  readConfig: Parameters<typeof createCopyRetry>[0],
  restore?: () => void,
): void {
  const retry = createCopyRetry(
    readConfig,
    runCopyInChild,
    edgeIsRunning,
    Date.now,
    restore,
  );
  setInterval(() => void retry(), 2000).unref();
}
