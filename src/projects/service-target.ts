import {
  resolveService,
  isInteractiveServiceCommand,
} from "./environment-manager/service-runner.js";
import { readManifest } from "./manifest/read-manifest.js";
import { placementRefusal, servicePlacement } from "./manifest/placement.js";
import { isProductionEnv } from "../shared/den-config.js";
import type { WorktreeRun } from "./worktree-run/store.js";

export function declaredCommand<T>(
  commands: Record<string, Record<string, T> | undefined> | undefined,
  env: string,
  cmd: string,
): T | undefined {
  const own = (o: object | undefined, k: string) =>
    o !== undefined && Object.prototype.hasOwnProperty.call(o, k);
  if (!own(commands, env)) return undefined;
  const forEnv = commands![env];
  return own(forEnv, cmd) ? forEnv![cmd] : undefined;
}

export function serviceTarget(
  service: string,
  ws: string | undefined,
  worktrees: { runs: () => WorktreeRun[] },
):
  | { ok: true; address: string; command?: string }
  | { ok: false; error: string } {
  const resolved = resolveService(service, ws);
  if (!resolved)
    return {
      ok: false,
      error: `Den doesn't know a service "${service}"${ws ? ` in project "${ws}"` : ""}; the services tool lists what it runs`,
    };
  const held = worktrees.runs().find((r) => r.address === resolved.address);
  if (held)
    return {
      ok: false,
      error: `${resolved.address} is running from ${held.agent}'s worktree: it can be started again when that run ends`,
    };
  const manifest = readManifest(resolved.repoPath);
  const refusal = placementRefusal(
    resolved.address,
    servicePlacement(manifest, resolved.subsystem, "local"),
    (e) => isProductionEnv(e),
    "up",
  );
  if (refusal) return { ok: false, error: refusal };
  const def = manifest
    ? declaredCommand(
        manifest.services?.[resolved.subsystem]?.commands,
        "local",
        "up",
      )
    : undefined;
  if (def && isInteractiveServiceCommand(def))
    return {
      ok: false,
      error: `"up" for ${resolved.address} needs an interactive terminal, which Den's tools don't have: its "up" can't be run from here`,
    };
  const command =
    def === undefined ? undefined : typeof def === "string" ? def : def.cmd;
  return {
    ok: true,
    address: resolved.address,
    ...(command ? { command } : {}),
  };
}
