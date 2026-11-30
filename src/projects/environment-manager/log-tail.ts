
import * as fs from "fs";
import { DAEMON_QUICK_EXIT_MS, LIVE_TAIL_LINES } from "../../shared/constants.js";
import { readManifest } from "../../shared/manifest/read-manifest.js";
import { findServiceContainer } from "./service-container.js";
import {
  getServiceLogPath,
  spawnStreaming,
} from "../../shared/process/spawn-streaming.js";
import type { LogSource, ResolvedService } from "../../shared/types/index.js";

export interface TailSource {
  kind: "manifest" | "docker" | "file";
  cmd: string;
  args: string[];
  cwd?: string;
  label: string;
}

export interface TailSourceInputs {
  repoPath?: string;
  logSource?: LogSource;
  container: string | null;
  daemonLogPath: string;
  daemonLogExists: boolean;
}

export function tailSourceCandidates(
  inputs: TailSourceInputs,
  lines: number = LIVE_TAIL_LINES,
): TailSource[] {
  const candidates: TailSource[] = [];
  if (inputs.logSource?.type === "shell" && inputs.logSource.cmd) {
    candidates.push({
      kind: "manifest",
      cmd: inputs.logSource.cmd,
      args: [],
      cwd: inputs.repoPath,
      label: `manifest log command: ${inputs.logSource.cmd}`,
    });
  }
  if (inputs.container) {
    candidates.push({
      kind: "docker",
      cmd: "docker",
      args: ["logs", "-f", "--tail", String(lines), inputs.container],
      label: `container logs: ${inputs.container}`,
    });
  }
  if (inputs.daemonLogExists) {
    candidates.push({
      kind: "file",
      cmd: "tail",
      args: ["-F", "-n", String(lines), inputs.daemonLogPath],
      label: `startup log: ${inputs.daemonLogPath}`,
    });
  }
  return candidates;
}

export function resolveTailSources(resolved: ResolvedService): TailSource[] {
  const manifest = readManifest(resolved.repoPath);
  const logSource = manifest?.services?.[resolved.subsystem]?.logs?.local;
  const container = findServiceContainer(
    resolved.repoName,
    resolved.repoPath,
    resolved.subsystem,
  );
  const daemonLogPath = getServiceLogPath(
    resolved.repoName,
    resolved.subsystem,
  );
  return tailSourceCandidates({
    repoPath: resolved.repoPath,
    logSource,
    container,
    daemonLogPath,
    daemonLogExists: fs.existsSync(daemonLogPath),
  });
}

export interface FollowCallbacks {
  onLine: (line: string) => void;
  onMeta: (line: string) => void;
}

export interface FollowHandle {
  done: Promise<number>;
  stop: () => void;
}

export interface FollowDeps {
  spawn?: typeof spawnStreaming;
  quickExitMs?: number;
}

export function followTailSources(
  candidates: TailSource[],
  { onLine, onMeta }: FollowCallbacks,
  deps: FollowDeps = {},
): FollowHandle {
  const spawn = deps.spawn ?? spawnStreaming;
  const quickExitMs = deps.quickExitMs ?? DAEMON_QUICK_EXIT_MS;

  let stopped = false;
  let current: ReturnType<typeof spawnStreaming> | null = null;
  let resolveDone!: (code: number) => void;
  const done = new Promise<number>((resolve) => (resolveDone = resolve));

  const tryCandidate = (index: number): void => {
    if (index >= candidates.length) {
      onMeta("── no live log stream available ──");
      resolveDone(1);
      return;
    }
    const source = candidates[index];
    const buffer: string[] = [];
    let confirmed = false;
    let quickTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      quickTimer = null;
      confirmed = true;
      onMeta(`── ${source.label} ──`);
      for (const line of buffer) onLine(line);
      buffer.length = 0;
    }, quickExitMs);

    current = spawn(
      source.cmd,
      source.args,
      { ...process.env },
      (line) => (confirmed ? onLine(line) : buffer.push(line)),
      (exitCode) => {
        if (quickTimer !== null) {
          clearTimeout(quickTimer);
          quickTimer = null;
        }
        if (stopped) {
          resolveDone(0);
          return;
        }
        if (!confirmed) {
          buffer.length = 0;
          tryCandidate(index + 1);
          return;
        }
        onMeta(`── log stream ended (${exitCode}) ──`);
        resolveDone(exitCode);
      },
      source.cwd,
      true,
    );
  };

  tryCandidate(0);

  return {
    done,
    stop: (): void => {
      stopped = true;
      if (!current) return;
      try {
        if (current.pid) process.kill(-current.pid, "SIGTERM");
        else current.kill("SIGTERM");
      } catch {
        try {
          current.kill("SIGTERM");
        } catch {
          /* empty */
        }
      }
    },
  };
}
