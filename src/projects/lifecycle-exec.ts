import type { ChildProcess } from "child_process";
import type { ResolvedService } from "../shared/types/index.js";
import type {
  RunCommandOptions,
  RunCommandResult,
  ServiceSecretEnvResult,
} from "./environment-manager/service-runner.js";
import type { ServiceHealthResult } from "./environment-manager/health.js";

export const LIFECYCLE_EXEC_CMDS = ["up", "down", "restart"] as const;
export type LifecycleExecCmd = (typeof LIFECYCLE_EXEC_CMDS)[number];

export function isLifecycleExecCmd(c: string): c is LifecycleExecCmd {
  return (LIFECYCLE_EXEC_CMDS as readonly string[]).includes(c);
}

export interface LifecycleExecDeps {
  run: (o: RunCommandOptions) => RunCommandResult;
  health: (r: ResolvedService) => Promise<ServiceHealthResult>;
  refreshRoutes?: (r: ResolvedService, workspace?: string) => boolean;
  secretEnv?: (
    address: string,
    cmd: LifecycleExecCmd,
    workspace?: string,
  ) => Promise<ServiceSecretEnvResult>;
  pollMs?: number;
  readyTimeoutMs?: number;
  settleMs?: number;
  restartMinMs?: number;
}

export interface LifecycleExecOptions {
  resolved: ResolvedService;
  cmd: LifecycleExecCmd;
  workspace?: string;
  env: NodeJS.ProcessEnv;
  emit: (e: Record<string, unknown>) => void;
  end: () => void;
  onClientClose: (fn: () => void) => void;
  onExit?: (exitCode: number, durationMs: number) => void;
}

async function alreadyHealthy(
  o: LifecycleExecOptions,
  deps: LifecycleExecDeps,
): Promise<boolean> {
  const h = await deps.health(o.resolved).catch(() => null);
  if (h?.health !== "ok") return false;
  const at = o.resolved.address;
  try {
    if (deps.refreshRoutes?.(o.resolved, o.workspace))
      o.emit({ type: "line", text: `${at}: re-rendered its edge routes` });
  } catch (e) {
    o.emit({
      type: "line",
      text: `${at}: its edge routes were not re-rendered: ${(e as Error).message.split("\n")[0]}`,
    });
  }
  o.emit({
    type: "line",
    text: `${at} is already up (healthy) — nothing to start`,
  });
  return true;
}

export async function streamLifecycleExec(
  o: LifecycleExecOptions,
  deps: LifecycleExecDeps,
): Promise<void> {
  const { resolved, cmd, emit } = o;
  const start = Date.now();
  let finished = false;
  let clientGone = false;
  const finish = (exitCode: number, explained = false): void => {
    if (finished) return;
    finished = true;
    const duration = Date.now() - start;
    o.onExit?.(exitCode, duration);
    if (clientGone) return;
    if (exitCode !== 0 && !explained)
      emit({ type: "error", text: `Command failed (exit ${exitCode})` });
    emit({ type: "done", exitCode, duration });
    o.end();
  };

  let proc: ChildProcess | null = null;
  let onServiceExitHook: (() => void) | undefined;
  o.onClientClose(() => {
    clientGone = true;
    try {
      proc?.kill();
    } catch {
      /* empty */
    }
  });

  if (cmd === "up" && (await alreadyHealthy(o, deps))) {
    finish(0);
    return;
  }

  const secrets = deps.secretEnv
    ? await deps.secretEnv(resolved.address, cmd, o.workspace)
    : { ok: true as const, secretEnv: undefined };
  if (!secrets.ok) {
    if (!clientGone) emit({ type: "error", text: secrets.message });
    finish(1, true);
    return;
  }

  const result = deps.run({
    address: resolved.address,
    command: cmd,
    workspace: o.workspace,
    runtime: "daemon",
    env: o.env,
    secretEnv: secrets.secretEnv,
    onLine: (text) => {
      if (!clientGone) emit({ type: "line", text });
    },
    onClose: finish,
    onServiceExit: (exitCode) => {
      onServiceExitHook?.();
      if (clientGone) return;
      emit({
        type: "service-exited",
        exitCode,
        repoName: resolved.repoName,
        subsystem: resolved.subsystem,
      });
    },
  });
  proc = result.proc;

  if (result.interactive) {
    try {
      proc.kill();
    } catch {
      /* empty */
    }
    emit({
      type: "error",
      text: `"${cmd}" requires an interactive terminal (HITL). Run it from your terminal.`,
    });
    finish(1, true);
    return;
  }
  if (result.detachable) {
    emit({ type: "started", detached: true });
    watchReady();
  }

  function watchReady(): void {
    const pollMs = deps.pollMs ?? 1000;
    const timeoutMs = deps.readyTimeoutMs ?? 120_000;
    const settleMs = deps.settleMs ?? 5000;
    const restartMinMs = deps.restartMinMs ?? 5000;
    const t0 = Date.now();
    let exited = false;
    let sawDown = false;
    const prevExit = onServiceExitHook;
    onServiceExitHook = () => {
      exited = true;
      prevExit?.();
    };
    const tick = async (): Promise<void> => {
      if (finished || clientGone || exited) return;
      const elapsed = Date.now() - t0;
      if (elapsed > timeoutMs) return;
      const h = await deps.health(resolved).catch(() => null);
      if (finished || clientGone || exited) return;
      if (h?.health === "ok") {
        if (cmd !== "restart" || sawDown || elapsed >= restartMinMs) {
          emit({ type: "ready", checked: true });
          return;
        }
      } else if (h?.health === "error") {
        sawDown = true;
      } else if (elapsed >= settleMs) {
        emit({ type: "ready", checked: false });
        return;
      }
      setTimeout(() => void tick(), pollMs);
    };
    setTimeout(() => void tick(), pollMs);
  }
}

export interface CollectedExec {
  ok: boolean;
  exitCode: number | null;
  ready: boolean;
  lines: string[];
  error?: string;
}

export function collectLifecycleExec(
  o: Omit<LifecycleExecOptions, "emit" | "end" | "onClientClose">,
  deps: LifecycleExecDeps,
  keep = 30,
): Promise<CollectedExec> {
  return new Promise((resolve) => {
    const lines: string[] = [];
    const errors: string[] = [];
    let closer: (() => void) | null = null;
    let settled = false;
    const settle = (r: Omit<CollectedExec, "lines" | "error">): void => {
      if (settled) return;
      settled = true;
      closer?.();
      resolve({
        ...r,
        lines: lines.slice(-keep),
        ...(errors.length ? { error: errors.join("\n") } : {}),
      });
    };
    void streamLifecycleExec(
      {
        ...o,
        emit: (e) => {
          if (e.type === "line" && typeof e.text === "string")
            lines.push(e.text);
          else if (e.type === "error" && typeof e.text === "string")
            errors.push(e.text);
          else if (e.type === "ready")
            settle({ ok: true, exitCode: null, ready: true });
          else if (e.type === "service-exited") {
            const code = Number(e.exitCode);
            settle({ ok: code === 0, exitCode: code, ready: false });
          } else if (e.type === "done") {
            const code = Number(e.exitCode);
            settle({ ok: code === 0, exitCode: code, ready: false });
          }
          if (lines.length > keep * 4) lines.splice(0, lines.length - keep);
        },
        end: () => undefined,
        onClientClose: (fn) => {
          closer = fn;
        },
      },
      deps,
    ).catch((e: unknown) => {
      errors.push(String((e as Error)?.message ?? e));
      settle({ ok: false, exitCode: 1, ready: false });
    });
  });
}
