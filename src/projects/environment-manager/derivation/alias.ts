
import type { GraphConfig } from "../../../shared/den-config.js";

export const DEFAULT_ALIASES: Record<string, string[]> = {};

export interface AliasResolver {
  knownRepos: Set<string>;
  infraRepo: string | null;
  infraSignals: RegExp[];
  resolve(token: string): string | null;
  eventSinks: Set<string>;
  sdkOrgs: string[];
  npmScopes: string[];
}

function norm(token: string): string {
  return token.trim().toLowerCase().replace(/_/g, "-");
}

export function buildAliasResolver(
  config?: GraphConfig,
  extraRepos: Iterable<string> = [],
): AliasResolver {
  const merged: Record<string, string[]> = {};
  for (const [repo, tokens] of Object.entries(DEFAULT_ALIASES)) {
    merged[repo] = [...tokens];
  }
  for (const [repo, tokens] of Object.entries(config?.aliases ?? {})) {
    merged[repo] = [...(merged[repo] ?? []), ...tokens];
  }
  for (const repo of extraRepos) merged[repo] ??= [];

  const lookup = new Map<string, string>();
  const eventSinks = new Set<string>();
  for (const repo of Object.keys(merged)) {
    lookup.set(norm(repo), repo);
    for (const token of merged[repo]) lookup.set(norm(token), repo);
    if ([repo, ...merged[repo]].some((t) => /-events$/.test(norm(t)))) {
      eventSinks.add(repo);
    }
  }

  return {
    knownRepos: new Set(Object.keys(merged)),
    infraRepo: config?.infra?.repo?.trim() || null,
    infraSignals: (config?.infra?.signals ?? []).map((s) => new RegExp(s)),
    resolve(token: string): string | null {
      return lookup.get(norm(token)) ?? null;
    },
    eventSinks,
    sdkOrgs: config?.sdk_orgs ?? [],
    npmScopes: (config?.npm_scopes ?? []).map((s) => s.replace(/^@/, "")),
  };
}
