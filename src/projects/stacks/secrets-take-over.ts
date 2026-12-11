import { spawnSync } from "child_process";
import * as fs from "fs";
import { projectName } from "./render.js";
import {
  assertSecretsTakeable,
  copySecrets,
  secretsAtRisk,
  secretsMove,
  secretsRefusal,
  type SecretsMove,
} from "./shared-edge.js";
import type { StackConfig, StackContext } from "./types.js";

function risk(ctx: StackContext, s: StackConfig) {
  return ctx.shared
    ? secretsAtRisk(
        ctx.edge,
        ctx.shared,
        projectName(s.name, ctx.workspace),
        s.generate,
      )
    : null;
}

export const secretsHeld = (ctx: StackContext, s: StackConfig): boolean =>
  risk(ctx, s) !== null;

export function assertSecretsKept(ctx: StackContext, s: StackConfig): void {
  const at = risk(ctx, s);
  if (at) throw new Error(secretsRefusal(s.name, at));
}

function projectContainers(project: string): boolean | null {
  const r = spawnSync(
    "docker",
    [
      "ps",
      "-a",
      "-q",
      "--filter",
      `label=com.docker.compose.project=${project}`,
    ],
    { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return r.error || r.status !== 0 ? null : (r.stdout ?? "").trim() !== "";
}

export function planSecrets(
  ctx: StackContext,
  s: StackConfig,
  takeOver: boolean,
): SecretsMove | "have" | null {
  if (!ctx.shared) {
    if (takeOver)
      throw new Error(
        `stack ${s.name}: --take-over-secrets is for a Den with edge.managed: false; this Den runs its own edge.`,
      );
    return null;
  }
  if (!takeOver) {
    assertSecretsKept(ctx, s);
    return null;
  }
  const project = projectName(s.name, ctx.workspace);
  if (!s.generate.length) return null;
  if (fs.existsSync(secretsMove(ctx.edge, ctx.shared, project).to))
    return "have";
  return assertSecretsTakeable(ctx.edge, ctx.shared, {
    stack: s.name,
    project,
    containers: projectContainers(project),
  });
}

export function prepareSecrets(
  ctx: StackContext,
  s: StackConfig,
  takeOver: boolean,
): void {
  const plan = planSecrets(ctx, s, takeOver);
  const project = projectName(s.name, ctx.workspace);
  if (plan === "have")
    console.log(
      `  ${project} already has generated secrets; nothing taken over`,
    );
  else if (plan) {
    copySecrets(plan);
    console.log(
      `  took over generated secrets for ${project} from ${plan.from}`,
    );
  }
}
