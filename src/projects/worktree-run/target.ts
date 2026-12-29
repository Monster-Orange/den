import { resolveService } from "../environment-manager/service-runner.js";
import { serviceSecretEnvSpec } from "../environment-manager/service-secret-spec.js";
import { isProductionEnv } from "../../shared/den-config.js";
import { readManifest } from "../manifest/read-manifest.js";
import { placementRefusal, servicePlacement } from "../manifest/placement.js";
import type { ResolvedService } from "../../shared/types/index.js";
import type { WorktreeTarget } from "../../approvals/worktree-run-held.js";
import { findWorktree, type CheckoutRefusal } from "./checkout.js";
import { commandIn, type CheckoutCommand } from "./command.js";
import { isRunning } from "./step.js";
import { runHolding } from "./store.js";

const REFUSED: Record<
  CheckoutRefusal | Extract<CheckoutCommand, { ok: false }>["code"],
  string
> = {
  "not-a-worktree": "git lists no such worktree for this service's repo",
  "main-checkout": "that is the main checkout, not a worktree of it",
  "no-branch": "that worktree is on no branch",
  "bad-characters":
    "its folder, branch or command has a control or text-direction character",
  "no-command": 'its manifest declares no local "up" command for this service',
  interactive: 'its "up" needs an interactive terminal',
};

export const worktreeTarget = (
  urlFor: (resolved: ResolvedService) => string | null,
  service: string,
  workspace: string | undefined,
  worktree: string,
): WorktreeTarget => {
  const resolved = resolveService(service, workspace);
  const no = (error: string): WorktreeTarget => ({ ok: false, error });
  if (!resolved || !workspace)
    return no(`Den doesn't know a service "${service}" in this project`);
  if (resolved.stack)
    return no("a compose stack can't run from a worktree yet");
  const holder = runHolding(resolved.address);
  if (holder)
    return no(
      `${resolved.address} is running from ${holder.agent}'s worktree until ${new Date(holder.endsAt).toISOString()}`,
    );
  const manifest = readManifest(resolved.repoPath);
  const refusal = placementRefusal(
    resolved.address,
    servicePlacement(manifest, resolved.subsystem, "local"),
    (e) => isProductionEnv(e),
    "up",
  );
  if (refusal) return no(refusal);
  const tree = findWorktree(resolved.repoPath, worktree);
  if (!tree.ok) return no(`${worktree}: ${REFUSED[tree.code]}`);
  const command = commandIn(tree.dir, resolved.subsystem);
  if (!command.ok) return no(`${tree.dir}: ${REFUSED[command.code]}`);
  return {
    ok: true,
    address: resolved.address,
    workspace,
    dir: tree.dir,
    branch: tree.branch,
    command: command.command,
    secrets: JSON.stringify(serviceSecretEnvSpec(resolved) ?? null),
    url: urlFor(resolved),
    mainRunning: isRunning(resolved.address),
  };
};
