
import type { DependsOnEntry } from "../../shared/types/index.js";

export interface NormalizedDep {
  service: string;
  wait: boolean;
}

export function depService(dep: DependsOnEntry): string {
  return typeof dep === "string" ? dep : dep.service;
}

export function normalizeDep(dep: DependsOnEntry): NormalizedDep {
  if (typeof dep === "string") return { service: dep, wait: false };
  return { service: dep.service, wait: dep.wait ?? false };
}
