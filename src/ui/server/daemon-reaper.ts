
import type { ServiceHealthResult } from "../../shared/environment-manager/health.js";
import type { DaemonRecord } from "../../shared/environment-manager/service-runner.js";
import type { ResolvedService } from "../../shared/types/index.js";

export interface DaemonReaperDeps {
  listDaemons: () => DaemonRecord[];
  resolveService: (
    address: string,
    workspace?: string,
  ) => ResolvedService | null;
  getActiveWorkspaces: () => string[];
  checkServiceHealth: (
    service: ResolvedService,
  ) => Promise<ServiceHealthResult>;
  unregisterDaemon: (address: string) => void;
  delay: (ms: number) => Promise<void>;
  retryDelayMs: number;
  rootOf: (daemon: DaemonRecord) => "here" | "other" | "unstamped";
  staleReason?: (
    daemon: DaemonRecord,
    running: Set<string> | null,
  ) => string | null;
  runningContainers?: () => Promise<Set<string> | null>;
}

export interface DaemonReapResult {
  removed: string[];
  kept: string[];
}

function resolveForDaemon(
  deps: DaemonReaperDeps,
  daemon: DaemonRecord,
): ResolvedService | null {
  const direct = deps.resolveService(daemon.address);
  if (direct) return direct;
  const candidates = [
    ...new Set([...(daemon.workspaces ?? []), ...deps.getActiveWorkspaces()]),
  ];
  for (const workspace of candidates) {
    const owned = deps.resolveService(daemon.address, workspace);
    if (owned) return owned;
  }
  return null;
}

export async function reapDeadDaemons(
  deps: DaemonReaperDeps,
): Promise<DaemonReapResult> {
  const removed: string[] = [];
  const kept: string[] = [];
  const daemons = deps.listDaemons();
  const running =
    deps.staleReason && daemons.some((d) => deps.rootOf(d) !== "other")
      ? await (deps.runningContainers?.() ?? Promise.resolve(null)).catch(
          () => null,
        )
      : null;

  await Promise.allSettled(
    daemons.map(async (daemon) => {
      try {
        const root = deps.rootOf(daemon);
        if (root === "other") {
          kept.push(daemon.address);
          return;
        }
        if (deps.staleReason?.(daemon, running)) {
          deps.unregisterDaemon(daemon.address);
          removed.push(daemon.address);
          return;
        }
        const service = resolveForDaemon(deps, daemon);
        if (!service) {
          if (root === "unstamped") {
            kept.push(daemon.address);
            return;
          }
          deps.unregisterDaemon(daemon.address);
          removed.push(daemon.address);
          return;
        }

        const first = await deps.checkServiceHealth(service);
        if (first.health !== "error") {
          kept.push(daemon.address);
          return;
        }

        await deps.delay(deps.retryDelayMs);
        const second = await deps.checkServiceHealth(service);
        if (second.health === "error") {
          deps.unregisterDaemon(daemon.address);
          removed.push(daemon.address);
        } else {
          kept.push(daemon.address);
        }
      } catch {
        kept.push(daemon.address);
      }
    }),
  );

  return { removed, kept };
}
