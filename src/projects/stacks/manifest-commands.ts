import * as path from "path";
import { getDistRoot } from "../../shared/paths.js";
import { readManifest } from "../manifest/read-manifest.js";
import type { RawManifest } from "../../shared/types/index.js";
import { manifestStackName } from "./config.js";
import { containerName, parseTarget, projectName } from "./render.js";

import { product } from "../../shared/product.js";
type CommandDef = string | { cmd: string; detachable?: boolean };

export function isPrimary(manifest: RawManifest, subsystem: string): boolean {
  const keys = Object.keys(manifest.services ?? {});
  if (manifest.entrypoint) return manifest.entrypoint === subsystem;
  return keys.length <= 1;
}

function denBin(): string {
  return JSON.stringify(path.join(getDistRoot(), "bin", `${product().cli}`));
}

export function stackCommandLine(
  sub: string,
  stackName: string,
  workspace: string,
  service?: string,
): string {
  const base = `${denBin()} stack ${sub} ${stackName} -w ${workspace}`;
  return service === undefined
    ? base
    : `${base} --service ${JSON.stringify(service)}`;
}

export function composeCommands(
  manifest: RawManifest,
  subsystem: string,
  repoName: string,
  workspace: string,
): Record<string, CommandDef> {
  if (!manifest.compose) return {};
  const service = isPrimary(manifest, subsystem) ? undefined : subsystem;
  const stack = (sub: string) => ({
    cmd: stackCommandLine(
      sub,
      manifestStackName(manifest, repoName),
      workspace,
      service,
    ),
    detachable: false,
  });
  return {
    up: stack("up"),
    down: stack("down"),
    restart: stack("restart"),
    ...(service === undefined ? { logs: stack("logs") } : {}),
  };
}

export function composeHealthCmd(
  manifest: RawManifest,
  subsystem: string,
  repoName: string,
  workspace: string,
): string | null {
  if (!manifest.compose) return null;
  const base = `${denBin()} stack health ${manifestStackName(manifest, repoName)} -w ${workspace}`;
  return isPrimary(manifest, subsystem)
    ? base
    : `${base} --service ${JSON.stringify(subsystem)}`;
}

export function composeServiceContainers(
  manifest: RawManifest,
  subsystem: string,
  repoName: string,
  stackWorkspace: string,
): string[] {
  if (!manifest.compose) return [];
  const project = projectName(
    manifestStackName(manifest, repoName),
    stackWorkspace,
  );
  const services = [subsystem];
  if (isPrimary(manifest, subsystem))
    for (const target of Object.values(manifest.compose.routes ?? {})) {
      try {
        services.push(parseTarget(target).service);
      } catch {
        /* empty */
      }
    }
  return [...new Set(services)].map((svc) => containerName(project, svc));
}

export function effectiveLocalCommands(
  manifest: RawManifest,
  subsystem: string,
  repoName: string,
  workspace: string,
): Record<string, CommandDef> {
  return {
    ...composeCommands(manifest, subsystem, repoName, workspace),
    ...(manifest.services?.[subsystem]?.commands?.local ?? {}),
  };
}

export function localCommandsFor(
  svc: { repoPath: string; repoName: string; subsystem: string },
  workspace: string,
): Record<string, CommandDef> {
  const m = readManifest(svc.repoPath);
  return m
    ? effectiveLocalCommands(m, svc.subsystem, svc.repoName, workspace)
    : {};
}
