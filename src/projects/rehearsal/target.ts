import * as fs from "node:fs";
import * as path from "node:path";
import { isWithin } from "../manifest/contained-read.js";
import { readManifestStacks } from "../stacks/config.js";
import { projectName } from "../stacks/render.js";
import {
  projectOwnership,
  resolve as resolveCompose,
  stackOwner,
} from "../stacks/runtime.js";
import { loadStackContext } from "../stacks/status.js";
import { composeServiceNames, stackRepoPath } from "../stacks/targets.js";
import { readCatalog } from "../environment-manager/catalog.js";
import {
  getWorkspaceByName,
  listWorkspaceServices,
} from "../environment-manager/workspaces.js";
import { refuse, type Planned } from "./plan.js";
import type { RehearsalTarget } from "./inspect.js";

export interface FoundTarget {
  target: RehearsalTarget;
  workspace: string;
}

const realOf = (p: string) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

function ownedBy(project: string, stack: string, repoPath: string): boolean {
  if (Object.hasOwn(readManifestStacks(project), stack)) return true;
  const ws = getWorkspaceByName(project);
  if (!ws) return false;
  return listWorkspaceServices(ws.config, readCatalog(), ws.name).some(
    (s) => s.repoPath && realOf(s.repoPath) === realOf(repoPath),
  );
}

function find(
  address: string,
  database: string | undefined,
  project: string | undefined,
  confined: boolean,
): Planned<FoundTarget> {
  const ctx = loadStackContext(project);
  const [stack = "", service = "", ...more] = address.split("/");
  const s = ctx.stacks[stack];
  if (!s || !service || more.length)
    return refuse("unknown_service", `${address} is not a <stack>/<service>`);
  const repoPath = stackRepoPath(s);
  if (confined && !ownedBy(project ?? "", stack, repoPath))
    return refuse("other_project", `stack ${stack} is not this project's`);
  const services = composeServiceNames(s);
  if (!services.includes(service))
    return refuse("unknown_service", `${stack} has no service ${service}`);
  const db = database ?? s.database?.service;
  if (!db || !services.includes(db))
    return refuse("no_database", `name ${stack}'s database service`);
  const files = (s.files.length ? s.files : ["docker-compose.yml"]).map((f) =>
    path.resolve(repoPath, s.dir ?? "", f),
  );
  if (files.some((f) => !isWithin(realOf(f), realOf(repoPath))))
    return refuse("outside_project", `${stack}'s compose files`);
  const owned = projectOwnership(ctx, s);
  if (!owned.known || owned.foreign.length)
    return refuse(
      "not_this_stack",
      `can't show that every container of ${owned.project} is ${stack}'s`,
    );
  const declared = (
    resolveCompose(ctx, s).services[service] as {
      build?: { context?: string; dockerfile?: string; target?: string };
    }
  )?.build;
  const context = declared?.context;
  return {
    ok: true,
    plan: {
      workspace: ctx.denWorkspace ?? ctx.workspace,
      target: {
        stack,
        service,
        database: db,
        composeProject: projectName(stack, ctx.workspace),
        owner: stackOwner(ctx, s),
        composeFile: files[0]!,
        repoPath,
        build: context
          ? {
              context,
              dockerfile: path.resolve(
                context,
                declared.dockerfile ?? "Dockerfile",
              ),
              ...(declared.target ? { target: declared.target } : {}),
            }
          : null,
      },
    },
  };
}

export function findTarget(
  ...args: Parameters<typeof find>
): Planned<FoundTarget> {
  try {
    return find(...args);
  } catch (e) {
    return refuse("stack_unreadable", (e as Error).message);
  }
}
