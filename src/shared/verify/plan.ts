import type { ChangeState } from "./changes.js";
import { VERIFY_KINDS, type VerifyMark, type VerifyModule } from "./config.js";

export type VerifyScope = "changed" | "all";
export const VERIFY_SCOPES: readonly VerifyScope[] = ["changed", "all"];

export type PlanWhy =
  | "smoke"
  | "changed"
  | "never-checked"
  | "depends"
  | "chosen"
  | "all";

export type CantReason =
  | "environment"
  | "production"
  | "production-declared"
  | "adapter-later"
  | "no-health-url";

export interface PlanModule extends VerifyModule {
  why: PlanWhy;
}

export interface CantRunModule extends PlanModule {
  reason: CantReason;
}

export interface VerifyPlan {
  project: string;
  env: string;
  shared: boolean;
  allow: "needed" | "none";
  scope: VerifyScope;
  chosen?: string[];
  modules: PlanModule[];
  cantRun: CantRunModule[];
  layers: Record<string, string[]>;
  nothingToRun: boolean;
  readOnly: boolean;
  trigger?: "schedule";
  reason?: "unchanged" | "none-declared" | "none-here";
}

export interface PlanInput {
  project: string;
  env: string;
  scope?: VerifyScope;
  chosen?: string[];
  modules: readonly VerifyModule[];
  layers: Record<string, string[]>;
  changes: Record<string, ChangeState>;
  trigger?: "schedule";
}

const RUNS_NOW = new Set(["cmd", "smoke"]);

export const PRODUCTION = "production";

function cantReason(
  m: VerifyModule,
  env: string,
  trigger?: "schedule",
): CantReason | null {
  if (m.environments !== "all" && !m.environments.includes(env))
    return "environment";
  if (env === PRODUCTION) {
    if (trigger === "schedule") {
      if (m.cmd !== undefined) return "production-declared";
      if (
        m.mark !== "reads-code-only" &&
        !(m.mark === "enforced" && m.adapter === "smoke")
      )
        return "production-declared";
    } else if (m.mark !== "reads-code-only") return "production";
  }
  if (!RUNS_NOW.has(m.adapter)) return "adapter-later";
  if (m.adapter === "smoke" && !(m.healthUrls[env] ?? []).length)
    return "no-health-url";
  return null;
}

function layerOrder(layers: Record<string, string[]>): Map<string, number> {
  const order = new Map<string, number>();
  const visit = (l: string, on: Set<string>) => {
    if (order.has(l) || on.has(l)) return;
    on.add(l);
    for (const d of [...(layers[l] ?? [])].sort()) visit(d, on);
    order.set(l, order.size);
  };
  for (const l of Object.keys(layers).sort()) visit(l, new Set());
  return order;
}

function dependents(layers: Record<string, string[]>, l: string): string[] {
  const out = new Set<string>();
  const walk = (x: string) => {
    for (const [k, deps] of Object.entries(layers))
      if (deps.includes(x) && !out.has(k)) {
        out.add(k);
        walk(k);
      }
  };
  walk(l);
  return [...out];
}

function sortModules<T extends VerifyModule>(
  xs: T[],
  layers: Record<string, string[]>,
): T[] {
  const lo = layerOrder(layers);
  const rank = (m: VerifyModule) =>
    m.mark === "reads-code-only" ? 0 : 1 + VERIFY_KINDS.indexOf(m.kind);
  return [...xs].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (lo.get(a.layer) ?? lo.size) - (lo.get(b.layer) ?? lo.size) ||
      a.name.localeCompare(b.name) ||
      a.repo.localeCompare(b.repo),
  );
}

export function planVerify(input: PlanInput): VerifyPlan {
  const scope = input.scope ?? "changed";
  const { env, layers } = input;
  const all = input.modules;
  let picked: PlanModule[];
  let reason: VerifyPlan["reason"];
  if (input.chosen) {
    const ids = new Set<string>();
    for (const c of input.chosen) {
      const hits = all.filter((m) => m.id === c || m.name === c);
      if (!hits.length) throw new Error(`there is no module "${c}"`);
      for (const h of hits) ids.add(h.id);
    }
    picked = all
      .filter((m) => ids.has(m.id))
      .map((m) => ({ ...m, why: "chosen" as const }));
  } else if (scope === "all") {
    picked = all.map((m) => ({ ...m, why: "all" as const }));
  } else {
    const state = (m: VerifyModule) => input.changes[m.id] ?? "never";
    const touched = all.filter((m) => state(m) !== "unchanged");
    if (!touched.length) {
      picked = [];
      if (all.length) reason = "unchanged";
    } else {
      const affected = new Set<string>();
      for (const m of touched)
        if (m.kind !== "smoke")
          for (const l of dependents(layers, m.layer)) affected.add(l);
      picked = [];
      for (const m of all) {
        const s = state(m);
        const why: PlanWhy | null =
          m.kind === "smoke"
            ? "smoke"
            : s === "changed"
              ? "changed"
              : s === "never"
                ? "never-checked"
                : affected.has(m.layer)
                  ? "depends"
                  : null;
        if (why) picked.push({ ...m, why });
      }
    }
  }
  const modules: PlanModule[] = [];
  const cantRun: CantRunModule[] = [];
  for (const m of picked) {
    const r = cantReason(m, env, input.trigger);
    if (r) cantRun.push({ ...m, reason: r });
    else modules.push(m);
  }
  if (!all.length) reason = "none-declared";
  else if (!modules.length && !reason) reason = "none-here";
  const shared = env !== "local";
  return {
    project: input.project,
    env,
    shared,
    allow: shared ? "needed" : "none",
    scope,
    ...(input.chosen ? { chosen: picked.map((m) => m.id) } : {}),
    modules: sortModules(modules, layers),
    cantRun: sortModules(cantRun, layers),
    layers,
    nothingToRun: modules.length === 0,
    readOnly: env === PRODUCTION,
    ...(input.trigger ? { trigger: input.trigger } : {}),
    ...(modules.length === 0 && reason ? { reason } : {}),
  };
}

export const MARK_WORDS: Readonly<Record<VerifyMark, string>> = {
  enforced: "enforced",
  "declared-read-only": "declared read-only",
  "reads-code-only": "reads code only",
  "declared-by-service": "declared by the service",
};
