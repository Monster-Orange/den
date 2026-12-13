import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

const HOST_RULE = /\bHost\(([^)]*)\)/g;
const QUOTED = /[`"']([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)[`"']/g;

export function routerHosts(text: string): { name: string; hosts: string[] }[] {
  let doc: { http?: { routers?: Record<string, { rule?: unknown }> } } | null;
  try {
    doc = yaml.parse(text);
  } catch {
    return [];
  }
  return Object.entries(doc?.http?.routers ?? {}).map(([name, r]) => ({
    name,
    hosts: hostsOfRule(typeof r?.rule === "string" ? r.rule : ""),
  }));
}

function hostsOfRule(rule: string): string[] {
  return [...rule.matchAll(HOST_RULE)].flatMap(([, args]) =>
    [...args.matchAll(QUOTED)].map(([, host]) => host.toLowerCase()),
  );
}

export function hostsIn(text: string): string[] {
  return routerHosts(text).flatMap((r) => r.hosts);
}

export function routedHosts(stateDir: string): string[] {
  const dir = path.join(stateDir, "dynamic");
  const hosts = new Set<string>();
  let files: string[] = [];
  try {
    files = fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  } catch {
    return [];
  }
  for (const f of files) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(dir, f), "utf-8");
    } catch {
      continue;
    }
    for (const host of hostsIn(text)) hosts.add(host);
  }
  return [...hosts].sort();
}

export function parseEdgeAliases(json: string): Map<string, string[]> {
  try {
    const nets = JSON.parse(json) as Record<
      string,
      { Aliases?: string[] | null } | null
    >;
    return new Map(Object.entries(nets).map(([n, v]) => [n, v?.Aliases ?? []]));
  } catch {
    return new Map();
  }
}

export function hasHosts(
  aliases: readonly string[],
  hosts: readonly string[],
): boolean {
  const have = new Set(aliases);
  return hosts.every((h) => have.has(h));
}
