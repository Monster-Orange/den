import { resolveService } from "../environment-manager/service-runner.js";
import { serviceSecretEnvSpec } from "../environment-manager/service-secret-spec.js";
import { isProductionEnv } from "../../shared/den-config.js";
import { readManifest } from "../manifest/read-manifest.js";
import { placementRefusal, servicePlacement } from "../manifest/placement.js";
import type { ResolvedService } from "../../shared/types/index.js";
import type { WorktreeTarget } from "../../approvals/worktree-run-held.js";
import { findWorktree, type CheckoutRefusal } from "./checkout.js";
import { commandIn, type CheckoutCommand } from "./command.js";
import fs from "node:fs";
import path from "node:path";
import { listRecords } from "../../shared/agents/records.js";
import { getStateDir } from "../../shared/paths.js";
import { mainIsRunning } from "./step.js";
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

const real = (dir: string): string => {
  try {
    return fs.realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
};

const within = (tree: string, cwd: string): boolean => {
  const at = path.relative(real(tree), real(cwd));
  return at !== ".." && !at.startsWith(`..${path.sep}`) && !path.isAbsolute(at);
};

const STARTS_CONTAINERS =
  /(^|[\s;&|/(])(docker|docker-compose|podman|opctl)([\s;&|)]|$)/;

export const worktreeTarget = async (
  urlFor: (resolved: ResolvedService) => string | null,
  service: string,
  workspace: string | undefined,
  worktree: string,
  agent: string,
): Promise<WorktreeTarget> => {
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
  const other = listRecords(getStateDir()).filter((r) =>
    within(tree.dir, r.cwd),
  );
  const owner = other.find((r) => r.id !== agent);
  if (owner && !other.some((r) => r.id === agent))
    return no(`${tree.dir} is ${owner.id}'s folder, not yours`);
  const command = commandIn(tree.dir, resolved.subsystem);
  if (!command.ok) return no(`${tree.dir}: ${REFUSED[command.code]}`);
  if (STARTS_CONTAINERS.test(command.command))
    return no(
      `${tree.dir}: a command that starts containers can't run from a worktree yet: Den couldn't stop them`,
    );
  return {
    ok: true,
    address: resolved.address,
    workspace,
    dir: tree.dir,
    branch: tree.branch,
    command: command.command,
    secrets: JSON.stringify(serviceSecretEnvSpec(resolved) ?? null),
    url: urlFor(resolved),
    mainRunning: await mainIsRunning(resolved.address, workspace),
  };
};
