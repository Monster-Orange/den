import {
  checkStackNamespace,
  readBlueprintStackNamespaces,
  readDenConfig,
  type DenConfig,
} from "../../shared/den-config.js";
import { readWorkspacesFile } from "../../shared/environment-manager/workspaces.js";
import { cachedRead } from "../../shared/read-cache.js";
import type { WorkspacesFile } from "../../shared/types/index.js";
import { stackWorkspace } from "./render.js";

export type StackNamespaceSource = "workspace" | "blueprint" | "default";

export interface StackNamespace {
  workspace: string;
  namespace: string;
  source: StackNamespaceSource;
  defaultNamespace: string;
  warnings: string[];
}

export interface StackNamespaceContext {
  file: Pick<WorkspacesFile, "workspaces">;
  blueprint: Record<string, string>;
}

export function readStackNamespaceContext(): StackNamespaceContext {
  return cachedRead("stack-namespace-context", () => {
    let file: StackNamespaceContext["file"] = { workspaces: {} };
    try {
      file = readWorkspacesFile() ?? file;
    } catch {
      /* empty */
    }
    let config: DenConfig | null = null;
    try {
      config = readDenConfig();
    } catch {
      /* empty */
    }
    return {
      file,
      blueprint: config ? readBlueprintStackNamespaces(config) : {},
    };
  });
}

export function resolveStackNamespace(
  name: string,
  ctx: StackNamespaceContext = readStackNamespaceContext(),
): StackNamespace {
  const defaultNamespace = stackWorkspace(name);
  const own = checkStackNamespace(
    `workspaces.${name}.stack_namespace (config/local/workspaces.yml)`,
    ctx.file.workspaces?.[name]?.stack_namespace,
  );
  const bp = ctx.blueprint[name];
  const warnings: string[] = [];
  if (own) {
    if (bp && bp !== own)
      warnings.push(
        `project ${name}: stack_namespace ${own} in workspaces.yml overrides the blueprint's stack_namespace ${bp}`,
      );
    return {
      workspace: name,
      namespace: own,
      source: "workspace",
      defaultNamespace,
      warnings,
    };
  }
  if (bp)
    return {
      workspace: name,
      namespace: bp,
      source: "blueprint",
      defaultNamespace,
      warnings,
    };
  return {
    workspace: name,
    namespace: defaultNamespace,
    source: "default",
    defaultNamespace,
    warnings,
  };
}

export interface StackNamespaceRow {
  workspace: string;
  stack_namespace: string | null;
  source: StackNamespaceSource | null;
  default: string;
  differs: boolean;
  warnings: string[];
  error?: string;
}

export function stackNamespaceRows(
  names: string[],
  ctx?: StackNamespaceContext,
): StackNamespaceRow[] {
  let c: StackNamespaceContext | null = ctx ?? null;
  let ctxError: string | null = null;
  if (!c)
    try {
      c = readStackNamespaceContext();
    } catch (e) {
      ctxError = (e as Error).message;
    }
  return names.map((workspace) => {
    const fallback = stackWorkspace(workspace);
    try {
      if (!c) throw new Error(ctxError ?? "unreadable");
      const ns = resolveStackNamespace(workspace, c);
      return {
        workspace,
        stack_namespace: ns.namespace,
        source: ns.source,
        default: ns.defaultNamespace,
        differs: ns.namespace !== ns.defaultNamespace,
        warnings: ns.warnings,
      };
    } catch (e) {
      return {
        workspace,
        stack_namespace: null,
        source: null,
        default: fallback,
        differs: false,
        warnings: [],
        error: (e as Error).message,
      };
    }
  });
}
