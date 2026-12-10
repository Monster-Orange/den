import {
  resolveService,
  serviceAliasCandidates,
} from "./environment-manager/service-runner.js";
import {
  getActiveWorkspaces,
  getFocusedWorkspaceName,
} from "./environment-manager/workspaces.js";

export type TargetWorkspace =
  | { ok: true; workspace: string | null }
  | { ok: false; error: string };

export function nameResolvesIn(name: string, ws: string): boolean {
  return (
    resolveService(name, ws) !== null ||
    serviceAliasCandidates(name, ws).length > 0
  );
}

export function projectNamedFirst(
  args: readonly string[],
  o: {
    projects: readonly string[];
    focus: string | null;
    resolves: (name: string, ws: string) => boolean;
  },
): { workspace: string; args: string[] } | null {
  const end = args.indexOf("--");
  const at = args.findIndex(
    (a, i) => (end === -1 || i < end) && !a.startsWith("-"),
  );
  const name = args[at];
  if (name === undefined || !o.projects.includes(name)) return null;
  if (o.focus && o.resolves(name, o.focus)) return null;
  return { workspace: name, args: args.filter((_, i) => i !== at) };
}

export function targetWorkspaceFor(
  names: readonly string[],
  o: {
    cli: string;
    command: string;
    focus: string | null;
    active: readonly string[];
    resolves: (name: string, ws: string) => boolean;
  },
): TargetWorkspace {
  if (names.length === 0) return { ok: true, workspace: null };
  const others = o.active.filter((w) => w !== o.focus);
  const where = new Map<string, string>();
  for (const name of names) {
    if (o.focus && o.resolves(name, o.focus)) {
      where.set(name, o.focus);
      continue;
    }
    const hits = others.filter((w) => o.resolves(name, w));
    if (hits.length === 0) {
      const looked = [o.focus, ...others].filter(Boolean).join(", ");
      return {
        ok: false,
        error: `"${name}" is not a service in any active project (${looked || "none active"}).`,
      };
    }
    if (hits.length > 1)
      return {
        ok: false,
        error:
          `"${name}" is in more than one active project: ` +
          `${hits.map((w) => `${w} (${o.cli} ${o.command} ${name} -w ${w})`).join(", ")}. ` +
          "Name one with -w.",
      };
    where.set(name, hits[0]);
  }
  const workspaces = [...new Set(where.values())];
  if (workspaces.length > 1)
    return {
      ok: false,
      error:
        "These names are in different projects: " +
        `${[...where].map(([n, w]) => `${n} (${w})`).join(", ")}. ` +
        `Run ${o.cli} ${o.command} once per project, with -w.`,
    };
  const ws = workspaces[0];
  return { ok: true, workspace: ws === o.focus ? null : ws };
}

export function resolveTargetWorkspace(
  names: readonly string[],
  cli: string,
  command: string,
): TargetWorkspace {
  return targetWorkspaceFor(names, {
    cli,
    command,
    focus: getFocusedWorkspaceName(),
    active: getActiveWorkspaces(),
    resolves: nameResolvesIn,
  });
}
