import type { StackServer } from "../../edge/server-routes.js";
import { composeServiceNames } from "./targets.js";
import { product } from "../../shared/product.js";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { readCatalog } from "../environment-manager/catalog.js";
import { readStackEdge } from "../../edge/config.js";
import { routeUrl } from "../../edge/render.js";
import {
  getActiveWorkspaces,
  getFocusedWorkspaceName,
  getWorkspaceByName,
  listWorkspaceServices,
} from "../environment-manager/workspaces.js";
import { readManifestStacks, readStacks } from "./config.js";
import { STACK_NAMESPACE_RE } from "../../shared/den-config.js";
import {
  resolveStackNamespace,
  type StackNamespaceSource,
} from "./namespace.js";
import { projectName } from "./render.js";
import {
  projectOwnership,
  rejoinEdgeNetworks,
  stackHealth,
  stackOwner,
  type StackContext,
} from "./runtime.js";

export interface StackRoute {
  name: string;
  url: string;
  target: string;
}

export interface StackStatus {
  name: string;
  repo: string;
  dir: string | null;
  project: string;
  routes: StackRoute[];
  uses: string[];
  services: string[];
  health?: { ok: boolean | null; detail: string };
}

export function resolveStackWorkspaces(
  denWorkspace?: string | null,
  env: NodeJS.ProcessEnv = process.env,
): {
  denWorkspace: string;
  stackWorkspace: string;
  source: StackNamespaceSource | "env";
} {
  const fkWs =
    denWorkspace ||
    env.DEN_WORKSPACE_OVERRIDE ||
    getFocusedWorkspaceName() ||
    "";
  const override = env.DEN_STACK_WORKSPACE;
  const resolved = override || !fkWs ? null : resolveStackNamespace(fkWs);
  const ws = override || resolved?.namespace || "main";
  if (!STACK_NAMESPACE_RE.test(ws))
    throw new Error(
      `project "${ws}" must be lowercase letters, digits and dashes`,
    );
  return {
    denWorkspace: fkWs,
    stackWorkspace: ws,
    source: resolved?.source ?? (override ? "env" : "default"),
  };
}

export function loadStackContext(denWorkspace?: string | null): StackContext {
  const {
    denWorkspace: fkWs,
    stackWorkspace: ws,
    source,
  } = resolveStackWorkspaces(denWorkspace);
  const edge = readStackEdge();
  const stacks = readStacks(undefined, {
    workspace: getWorkspaceByName(fkWs) ? fkWs : undefined,
  });
  return {
    edge,
    stacks,
    workspace: ws,
    denWorkspace: fkWs,
    namespaceSource: source,
  };
}

export interface ProjectClash {
  project: string;
  stacks: string[];
  foreign: string[];
}

export function stackProjectClashes(
  contexts: StackContext[] = allStackContexts(),
  ownership: typeof projectOwnership = projectOwnership,
): ProjectClash[] {
  const by = new Map<
    string,
    { owners: Set<string>; stacks: Set<string>; foreign: Set<string> }
  >();
  for (const ctx of contexts)
    for (const st of Object.values(ctx.stacks)) {
      const project = projectName(st.name, ctx.workspace);
      const e = by.get(project) ?? {
        owners: new Set(),
        stacks: new Set(),
        foreign: new Set(),
      };
      by.set(project, e);
      e.owners.add(stackOwner(ctx, st));
      e.stacks.add(`${st.name} (${ctx.denWorkspace ?? ctx.workspace})`);
      const o = ownership(ctx, st);
      for (const f of o.foreign) e.foreign.add(f);
    }
  const out: ProjectClash[] = [];
  for (const [project, e] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
    const foreign = e.owners.size > 1 ? [] : [...e.foreign].sort();
    if (e.owners.size > 1 || foreign.length)
      out.push({ project, stacks: [...e.stacks].sort(), foreign });
  }
  return out;
}

export function allStackContexts(): StackContext[] {
  const contexts: StackContext[] = [];
  for (const ws of new Set([null, ...getActiveWorkspaces()]))
    try {
      contexts.push(loadStackContext(ws));
    } catch {
      /* empty */
    }
  return contexts;
}

export function rejoinRunningStacks(
  onLine: (line: string) => void = console.log,
  server?: StackServer,
): string[] {
  return rejoinEdgeNetworks(allStackContexts(), onLine, server);
}

export function emptyStacksReason(o: {
  workspace: string;
  workspaceExists: boolean;
  configStacks: number;
}): string {
  const cfg = `the org config (${product().configFile}) declares no stacks:`;
  if (!o.workspaceExists)
    return (
      `no stacks: project "${o.workspace}" does not exist here, so no ` +
      `repo manifest was read, and ${cfg}`
    );
  return (
    `no stacks: ${cfg}, and no repo of project "${o.workspace}" has a ` +
    `compose: block in its ${product().manifestYml}`
  );
}

const MANIFEST_DOCS =
  "https://github.com/Monster-Orange/den/blob/main/docs/reference.md#repos-opt-in-with-a-manifest";

export function emptyStacksExamples(): string {
  return (
    `Add one of these: \`compose: {}\` in a repo's ${product().manifestYml}, ` +
    `which runs its docker-compose.yml (a manifest with this block: ` +
    `${MANIFEST_DOCS} ); or \`stacks: {web: {repo: your-repo}}\` in ` +
    `${product().configFile}, with your repo's name`
  );
}

export function stackStatuses(
  ctx: StackContext,
  opts: { health?: boolean; healthOf?: typeof stackHealth } = {},
): StackStatus[] {
  const healthOf = opts.healthOf ?? stackHealth;
  return Object.values(ctx.stacks).map((s) => {
    const status: StackStatus = {
      name: s.name,
      repo: s.repo,
      dir: s.dir ?? null,
      project: projectName(s.name, ctx.workspace),
      routes: Object.entries(s.routes).map(([route, target]) => ({
        name: route,
        url: routeUrl(`${route}.${s.name}`, ctx.edge),
        target,
      })),
      uses: [...s.uses],
      services: composeServiceNames(s),
    };
    if (opts.health) {
      try {
        status.health = healthOf(ctx, s);
      } catch (e) {
        status.health = { ok: null, detail: (e as Error).message };
      }
    }
    return status;
  });
}

export interface WorkspaceStack {
  name: string;
  repo: string;
  project: string;
}

export interface RunningProject {
  project: string;
  workingDir: string;
}

export function runningComposeProjects(): RunningProject[] | null {
  const r = spawnSync(
    "docker",
    [
      "ps",
      "--format",
      '{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}',
    ],
    { encoding: "utf-8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] },
  );
  if (r.error || r.status !== 0) return null;
  const seen = new Map<string, RunningProject>();
  for (const line of (r.stdout ?? "").split("\n")) {
    const [project = "", workingDir = ""] = line.trim().split("\t");
    if (project && !seen.has(project))
      seen.set(project, { project, workingDir: workingDir.trim() });
  }
  return [...seen.values()];
}

function pathForms(p: string): string[] {
  try {
    const real = fs.realpathSync(p);
    return real === p ? [p] : [p, real];
  } catch {
    return [p];
  }
}

export function runningWorkspaceStacks(
  workspace: string,
  running: () => RunningProject[] | null = runningComposeProjects,
): WorkspaceStack[] | null {
  const ws = getWorkspaceByName(workspace);
  if (!ws) return [];
  const denStacks = new Map<string, { name: string; repo: string }>();
  const checkouts: { repo: string; forms: string[] }[] = [];
  try {
    const { stackWorkspace: suffix } = resolveStackWorkspaces(workspace);
    for (const s of Object.values(readManifestStacks(workspace)))
      denStacks.set(projectName(s.name, suffix), {
        name: s.name,
        repo: s.repo,
      });
    const seen = new Set<string>();
    for (const svc of listWorkspaceServices(ws.config, readCatalog(), ws.name))
      if (svc.repoPath && !seen.has(svc.repoPath)) {
        seen.add(svc.repoPath);
        checkouts.push({ repo: svc.repoName, forms: pathForms(svc.repoPath) });
      }
  } catch {
    return null;
  }
  if (denStacks.size === 0 && checkouts.length === 0) return [];
  const up = running();
  if (!up) return null;
  const inside = (dir: string, root: string): boolean =>
    dir === root || dir.startsWith(`${root}${path.sep}`);
  const out: WorkspaceStack[] = [];
  for (const { project, workingDir } of up) {
    const den = denStacks.get(project);
    if (den) {
      out.push({ ...den, project });
      continue;
    }
    if (!workingDir) continue;
    const dirs = pathForms(workingDir);
    const owner = checkouts.find((c) =>
      c.forms.some((root) => dirs.some((d) => inside(d, root))),
    );
    if (owner) out.push({ name: project, repo: owner.repo, project });
  }
  return out;
}
