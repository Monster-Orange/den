import type { Environment } from "../../shared/types/index.js";
import {
  isProductionEnv,
  type ResolvedMcpConfig,
} from "../../shared/den-config.js";
import {
  placementRefusal,
  type Placement,
} from "../../projects/manifest/placement.js";

export class Refusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Refusal";
  }
}

export const LIFECYCLE_CMDS = ["up", "down", "restart"] as const;
export type LifecycleCmd = (typeof LIFECYCLE_CMDS)[number];

export function assertLifecycleCmd(cmd: string): asserts cmd is LifecycleCmd {
  if (!(LIFECYCLE_CMDS as readonly string[]).includes(cmd))
    throw new Refusal(
      `"${cmd}" is not a lifecycle command: agents may run only ${LIFECYCLE_CMDS.join(", ")}.`,
    );
}

export function lifecycleExecRefusal(
  who: string,
  search?: URLSearchParams,
): string | null {
  const cmd = search?.get("cmd") ?? "";
  const env = search?.get("env") ?? "local";
  if (!(LIFECYCLE_CMDS as readonly string[]).includes(cmd))
    return `${who} can run ${LIFECYCLE_CMDS.join(", ")} only, not "${cmd}".`;
  if (env !== "local")
    return `${who} can run a service on local only, not on ${env}.`;
  return null;
}

export function assertLocalEnv(env: string): void {
  if (env !== "local")
    throw new Refusal(
      `service actions are local only (env "${env}" refused); nothing remote is ever started or stopped.`,
    );
}

export interface ServiceEntryLike {
  repo?: string;
  service?: string;
  commands: string[];
  mode?: string;
  runs?: Placement["runs"];
  target?: Placement["target"];
  inWorkspaces?: string[];
}

export function runsLocally(entry: ServiceEntryLike): boolean {
  if (entry.runs !== undefined && entry.runs !== "local") return false;
  return entry.commands.includes("up");
}

export function assertRunsLocally(
  entry: ServiceEntryLike,
  command: string = "up",
): void {
  const address = `${entry.repo ?? "?"}/${entry.service ?? "?"}`;
  if (entry.runs === "remote")
    throw new Refusal(
      placementRefusal(
        address,
        { runs: "remote", target: entry.target ?? null },
        (e) => isProductionEnv(e),
        command,
      ) ?? `${address} runs remotely; nothing to ${command} here`,
    );
  if (!runsLocally(entry))
    throw new Refusal(
      `${address} is not run locally (its manifest has no local "up" command), so agents may not start, stop or restart it.`,
    );
}

const PRODUCTION: readonly string[] = ["production", "prod"];

export function assertRunTestsAllowed(
  args: { pillar: string; env: string; mode?: string },
  cfg: ResolvedMcpConfig,
): void {
  if (PRODUCTION.includes(args.env))
    throw new Refusal("run_tests never targets production.");
  if (!cfg.runTestsEnvs.includes(args.env as Environment))
    throw new Refusal(
      `env "${args.env}" is not in mcp.run_tests.envs (allowed: ${cfg.runTestsEnvs.join(", ")}).`,
    );
  if (
    args.pillar === "security" &&
    args.mode === "full" &&
    args.env !== "local"
  )
    throw new Refusal(
      `security mode "full" (active attacks) is local only (env "${args.env}" refused).`,
    );
}

export interface SecurityPlanLike {
  ok: boolean;
  errors?: string[];
}

export function assertSecurityPlanOk(plan: SecurityPlanLike): void {
  if (!plan.ok)
    throw new Refusal(
      `the security plan refused this run: ${(plan.errors ?? []).join(" ") || "no reason given"}`,
    );
}

export function assertSyncableRepo(
  repo: string,
  services: readonly ServiceEntryLike[],
): void {
  const entries = services.filter((s) => s.repo === repo);
  if (entries.length === 0)
    throw new Refusal(`no repo named "${repo}" in the project.`);
  if (!entries.some((s) => s.mode === "managed"))
    throw new Refusal(
      `${repo} is dev-managed (your own checkout): sync only updates managed clones, never a dev-managed one.`,
    );
}

export function assertLogsEnv(env: string, cfg: ResolvedMcpConfig): void {
  if (env !== "local" && !cfg.logsRemote)
    throw new Refusal(
      `remote log sources (env "${env}") are off: set mcp.logs.remote: true to allow them.`,
    );
}
