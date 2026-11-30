
import { READINESS_TIMEOUT_MS, READINESS_INTERVAL_MS } from "../../shared/constants.js";
import { checkServiceHealth } from "./health.js";
import type { Environment, ResolvedService } from "../../shared/types/index.js";

export interface WaitForReadyOptions {
  timeoutMs?: number;
  intervalMs?: number;
  onTick?: (detail: string) => void;
  isCancelled?: () => boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface WaitForReadyResult {
  ok: boolean;
  detail?: string;
  skipped?: boolean;
  elapsedMs: number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

export async function waitForReady(
  resolved: ResolvedService,
  env: Environment,
  opts: WaitForReadyOptions = {},
): Promise<WaitForReadyResult> {
  const timeoutMs = opts.timeoutMs ?? READINESS_TIMEOUT_MS;
  const intervalMs = opts.intervalMs ?? READINESS_INTERVAL_MS;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? defaultSleep;

  const start = now();
  const deadline = start + timeoutMs;
  let last = await checkServiceHealth(resolved, env);

  if (last.health === "unknown") {
    return {
      ok: true,
      skipped: true,
      detail: last.healthDetail,
      elapsedMs: now() - start,
    };
  }

  while (last.health !== "ok") {
    if (opts.isCancelled?.()) {
      return { ok: false, detail: "cancelled", elapsedMs: now() - start };
    }
    if (now() >= deadline) {
      return {
        ok: false,
        detail: last.healthDetail ?? "timeout",
        elapsedMs: now() - start,
      };
    }
    opts.onTick?.(last.healthDetail ?? "not ready");
    await sleep(intervalMs);
    if (opts.isCancelled?.()) {
      return { ok: false, detail: "cancelled", elapsedMs: now() - start };
    }
    last = await checkServiceHealth(resolved, env);
  }

  return { ok: true, elapsedMs: now() - start };
}
