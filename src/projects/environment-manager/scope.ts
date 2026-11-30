import { readUserConfig, type UserConfig } from "../../shared/den-config.js";
import type { WorkspaceConfig } from "../../shared/types/index.js";
import { readWorkspacesFile } from "./workspaces.js";

export type ViewScope = string;
export const ALL_ACTIVE = "all";

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function storedScope(user: Pick<UserConfig, "view">): ViewScope {
  const s = user.view?.scope;
  return typeof s === "string" && s !== ALL_ACTIVE && NAME.test(s)
    ? s
    : ALL_ACTIVE;
}

export function scopeWorkspaceNames(
  scope: ViewScope,
  ws: { active: string[]; focus: string | null; known: string[] },
): string[] {
  const active = ws.active.filter((n) => ws.known.includes(n));
  if (scope !== ALL_ACTIVE && active.includes(scope)) return [scope];
  const focus = ws.focus && active.includes(ws.focus) ? ws.focus : null;
  return [...(focus ? [focus] : []), ...active.filter((n) => n !== focus)];
}

export interface ScopeView {
  scope: ViewScope;
  fellBack: boolean;
  workspaces: { name: string; config: WorkspaceConfig }[];
  focus: string | null;
}

export function scopeView(scope?: ViewScope): ScopeView {
  const want = scope ?? storedScope(readUserConfig());
  const file = readWorkspacesFile();
  const known = Object.keys(file.workspaces);
  const focusName =
    process.env.DEN_WORKSPACE_OVERRIDE ?? file.focus ?? file.active[0] ?? null;
  const focus = focusName && file.workspaces[focusName] ? focusName : null;
  const names = scopeWorkspaceNames(want, {
    active: file.active,
    focus,
    known,
  });
  return {
    scope: want,
    fellBack: want !== ALL_ACTIVE && !names.includes(want),
    workspaces: names.map((name) => ({
      name,
      config: file.workspaces[name],
    })),
    focus,
  };
}

export function pollView(): ScopeView {
  return scopeView(ALL_ACTIVE);
}

export function inViewMarker(
  view: ScopeView,
): (owners: readonly string[] | undefined) => boolean {
  const names = new Set(view.workspaces.map((w) => w.name));
  return (owners) => !owners?.length || owners.some((o) => names.has(o));
}

export function scopeKey(view: ScopeView): string {
  return view.workspaces.map((w) => w.name).join(",");
}

export function parseScope(
  raw: unknown,
  active: string[],
): { ok: true; value: ViewScope } | { ok: false; error: string } {
  if (raw === ALL_ACTIVE) return { ok: true, value: ALL_ACTIVE };
  if (typeof raw !== "string" || !NAME.test(raw))
    return { ok: false, error: `scope must be "all" or a project name` };
  if (!active.includes(raw))
    return { ok: false, error: `project "${raw}" is not active` };
  return { ok: true, value: raw };
}

export function storedView(scope: ViewScope): UserConfig["view"] | undefined {
  return scope === ALL_ACTIVE ? undefined : { scope };
}

export function scopePayload(view: ScopeView): {
  scope: ViewScope;
  fellBack: boolean;
  inView: string[];
  focus: string | null;
} {
  return {
    scope: view.fellBack ? ALL_ACTIVE : view.scope,
    fellBack: view.fellBack,
    inView: view.workspaces.map((w) => w.name),
    focus: view.focus,
  };
}

export function takeScopeFlag(argv: string[]): {
  scope: string | null;
  rest: string[];
  error?: string;
} {
  const rest: string[] = [];
  let scope: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--scope") {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-"))
        return { scope: null, rest, error: "--scope needs all or a project" };
      scope = v;
      i++;
    } else if (a.startsWith("--scope=")) scope = a.slice("--scope=".length);
    else rest.push(a);
  }
  return { scope, rest };
}

export function scopeLine(view: ScopeView): string {
  const names = view.workspaces.map((w) => w.name);
  const what =
    view.scope !== ALL_ACTIVE && !view.fellBack
      ? view.scope
      : `all active (${names.join(", ") || "none"})`;
  const fell = view.fellBack ? ` (${view.scope} is not active)` : "";
  return `Scope: ${what}${fell} · focus: ${view.focus ?? "none"}`;
}

export function ownersSuffix(owners: string[] | undefined): string {
  return owners && owners.length > 1 ? ` · ${owners.join(", ")}` : "";
}
