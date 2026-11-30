import { DEN_WORKSPACES_DIR } from "../projects/environment-manager/workspaces.js";
import { claimOwnRoot } from "../projects/environment-manager/workspaces-root.js";
import { getDistRoot, getStateDir } from "./paths.js";
import { product } from "./product.js";
import { claimStateDir, ownStateDirProblem } from "../secrets/state-folder.js";

function stateFolderWarnings(): string[] {
  const out: string[] = [];
  const ignored = ownStateDirProblem(getDistRoot());
  if (ignored) out.push(ignored);
  if (claimStateDir(getStateDir(), getDistRoot()).shared)
    out.push(
      `another copy of ${product().title} on this computer uses this state folder: Settings › Hub's Connect offers to give this one its own`,
    );
  return out;
}

function projectsFolderWarnings(): string[] {
  const own = claimOwnRoot(getDistRoot(), product().workspacesDir);
  const out: string[] = [];
  if (own.dir !== DEN_WORKSPACES_DIR)
    out.push(
      `another copy of ${product().title} took the shared projects folder; restart to use ${own.dir}`,
    );
  for (const dir of own.leftBehind)
    out.push(
      `${dir} holds clones from before this copy had its own projects folder (${own.dir}); move them there by hand`,
    );
  return out;
}

export function startupFolderWarnings(): string[] {
  const out: string[] = [];
  for (const [what, check] of [
    ["state folder", stateFolderWarnings],
    ["projects folder", projectsFolderWarnings],
  ] as const) {
    try {
      out.push(...check());
    } catch (e) {
      out.push(`${what}: ${(e as Error).message}`);
    }
  }
  return out;
}
