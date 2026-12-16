import * as fs from "fs";
import {
  UNPUSHED_CODE,
  UNPUSHED_ERROR,
  UnpushedWorkError,
  repoScan,
  unpushedScan,
  type RepoWork,
} from "./unpushed-work.js";
import {
  deleteWorkspaceDirectory,
  workspaceDirectoryPath,
} from "./environment-manager/workspace-manager.js";

export interface CleanupRow {
  address: string;
  cloneDir: string;
}

export interface CleanupTargets {
  devManaged: CleanupRow[];
  denManaged: CleanupRow[];
}

export interface DeleteFlags {
  cleanupDirectory: boolean;
  cleanupDev: boolean;
  cleanupDen: boolean;
  deleteUnpushed: Ticked;
}

type Scope = "directory" | "dev" | "den";
export type Ticked = boolean | Partial<Record<Scope, string[]>>;

export function tickedFrom(sent: unknown): Ticked {
  if (sent === true) return true;
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) return false;
  const out: Partial<Record<Scope, string[]>> = {};
  for (const scope of ["directory", "dev", "den"] as const) {
    const keys = (sent as Record<string, unknown>)[scope];
    if (Array.isArray(keys))
      out[scope] = keys.filter((k): k is string => typeof k === "string");
  }
  return out;
}

export interface UnpushedByScope {
  directory: RepoWork[];
  dev: RepoWork[];
  den: RepoWork[];
  fetched?: {
    directory: number | null;
    dev: number | null;
    den: number | null;
  };
}

export interface DeleteAnswer {
  status: number;
  body: Record<string, unknown>;
}

function scanClones(rows: CleanupRow[]): {
  work: RepoWork[];
  fetchedAt: number | null;
} {
  const work: RepoWork[] = [];
  let oldest: number | null = null;
  for (const r of rows) {
    const scan = repoScan(r.cloneDir, r.address.split("/").pop() ?? r.address);
    work.push(...scan.work);
    const at = scan.fetchedAt;
    if (at !== null && (oldest === null || at < oldest)) oldest = at;
  }
  return { work, fetchedAt: oldest };
}

export function unpushedForDelete(
  name: string,
  targets: CleanupTargets,
): UnpushedByScope {
  const folder = unpushedScan(workspaceDirectoryPath(name));
  const dev = scanClones(targets.devManaged);
  const den = scanClones(targets.denManaged);
  return {
    directory: folder.work,
    dev: dev.work,
    den: den.work,
    fetched: {
      directory: folder.fetchedAt,
      dev: dev.fetchedAt,
      den: den.fetchedAt,
    },
  };
}

const refusal = (unpushed: UnpushedByScope): DeleteAnswer => ({
  status: 409,
  body: {
    ok: false,
    code: UNPUSHED_CODE,
    error: UNPUSHED_ERROR,
    unpushed,
  },
});

export function unpushedRefusal(
  name: string,
  targets: CleanupTargets,
  flags: DeleteFlags,
): DeleteAnswer | null {
  const ticked = flags.deleteUnpushed;
  if (
    ticked === true ||
    !(flags.cleanupDirectory || flags.cleanupDev || flags.cleanupDen)
  )
    return null;
  const found = unpushedForDelete(name, targets);
  const asked: UnpushedByScope = {
    directory: flags.cleanupDirectory ? found.directory : [],
    dev: flags.cleanupDev ? found.dev : [],
    den: flags.cleanupDen ? found.den : [],
  };
  const unseen = (scope: Scope): boolean => {
    const seen = new Set((ticked && ticked[scope]) || []);
    return asked[scope].some((w) => !seen.has(w.key));
  };
  return (["directory", "dev", "den"] as const).some(unseen)
    ? refusal(asked)
    : null;
}

export function removeChosen(
  name: string,
  targets: CleanupTargets,
  flags: DeleteFlags,
): DeleteAnswer | null {
  const changed = unpushedRefusal(name, targets, flags);
  if (changed) return changed;
  const notDeleted: string[] = [];
  const remove = (where: string, rm: () => void) => {
    try {
      rm();
    } catch (e) {
      if (e instanceof UnpushedWorkError) throw e;
      notDeleted.push(`${where} (${(e as Error).message})`);
    }
  };
  try {
    if (flags.cleanupDirectory)
      remove(workspaceDirectoryPath(name), () =>
        deleteWorkspaceDirectory(name, { deleteUnpushed: true }),
      );
    const clones = [
      ...(flags.cleanupDev ? targets.devManaged : []),
      ...(flags.cleanupDen ? targets.denManaged : []),
    ];
    for (const { cloneDir } of clones)
      remove(cloneDir, () =>
        fs.rmSync(cloneDir, { recursive: true, force: true }),
      );
  } catch (e) {
    if (!(e instanceof UnpushedWorkError)) throw e;
    return refusal({ directory: e.work, dev: [], den: [] });
  }
  if (!notDeleted.length) return null;
  return {
    status: 500,
    body: {
      ok: false,
      code: "folder_not_deleted",
      error: `Not deleted: ${notDeleted.join("; ")}. The project is still listed; try again once it can be removed.`,
      notDeleted,
    },
  };
}
