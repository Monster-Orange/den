import * as fs from "fs";
import * as path from "path";
import { parse } from "yaml";
import { includeFiles, isOwnedElsewhere, isStackRoutes } from "./runtime.js";
import { routeFileProblem } from "./route-file.js";
import type { EdgeConfig } from "./types.js";

export interface IncludedRouter {
  name: string;
  file: string;
  rule: string;
  service: string;
  entryPoints: string[];
  hosts: string[];
  tls: boolean;
  secure: boolean;
  upstream: string;
}

export function routerUrls(r: Pick<IncludedRouter, "hosts" | "secure">) {
  const scheme = r.secure ? "https://" : "http://";
  return r.hosts.map((h) => scheme + h);
}

export interface IncludedRouters {
  routers: IncludedRouter[];
  errors: { file: string; error: string; code?: string }[];
}

export function ruleHosts(rule: string): string[] {
  const out: string[] = [];
  for (const m of rule.matchAll(/\bHost\(([^)]*)\)/g))
    for (const q of m[1].matchAll(/[`"']([^`"']+)[`"']/g))
      if (!out.includes(q[1])) out.push(q[1]);
  return out;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function routersOf(doc: unknown, file: string): IncludedRouter[] {
  const http = (
    doc as { http?: { routers?: unknown; services?: unknown } } | null
  )?.http;
  const routers = http?.routers;
  if (!routers || typeof routers !== "object" || Array.isArray(routers))
    return [];
  const services = obj(http?.services);
  return Object.entries(routers as Record<string, unknown>).map(([name, r]) => {
    const o = obj(r);
    const rule = str(o.rule);
    const service = str(o.service);
    const entryPoints = Array.isArray(o.entryPoints)
      ? o.entryPoints.filter((e): e is string => typeof e === "string")
      : [];
    const tls = o.tls !== undefined && o.tls !== null && o.tls !== false;
    return {
      name,
      file,
      rule,
      service,
      entryPoints,
      hosts: ruleHosts(rule),
      tls,
      secure: tls || entryPoints.includes("websecure"),
      upstream: serverUrls(services[service]).join(", ") || service,
    };
  });
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

function serverUrls(svc: unknown): string[] {
  const servers = obj(obj(svc).loadBalancer).servers;
  return Array.isArray(servers)
    ? servers.map((x) => str(obj(x).url)).filter(Boolean)
    : [];
}

export function includedRouters(cfg: EdgeConfig): IncludedRouters {
  const out: IncludedRouters = { routers: [], errors: [] };
  if (!cfg.include) return out;
  let files: string[];
  try {
    files = includeFiles(cfg.include).filter((f) => !isOwnedElsewhere(f));
  } catch (e) {
    out.errors.push({
      file: path.basename(cfg.include),
      error: (e as Error).message,
    });
    return out;
  }
  for (const file of files) {
    try {
      const doc: unknown = parse(
        fs.readFileSync(path.join(cfg.include, file), "utf-8"),
      );
      out.routers.push(...routersOf(doc, file));
    } catch (e) {
      out.errors.push({ file, error: (e as Error).message.split("\n")[0] });
    }
  }
  return out;
}

export function stackRouters(cfg: EdgeConfig): IncludedRouters {
  const out: IncludedRouters = { routers: [], errors: [] };
  const dyn = path.join(cfg.stateDir, "dynamic");
  let files: string[];
  try {
    files = fs
      .readdirSync(dyn, { withFileTypes: true })
      .filter((e) => e.isFile() && isStackRoutes(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    return out;
  }
  for (const file of files) {
    try {
      const text = fs.readFileSync(path.join(dyn, file), "utf-8");
      const problem = routeFileProblem(text);
      if (problem) {
        out.errors.push({
          file,
          error: `the edge rejects this file: ${problem.reason}`,
          code: `stack_routes.${problem.code}`,
        });
        continue;
      }
      out.routers.push(...routersOf(parse(text), file));
    } catch (e) {
      out.errors.push({ file, error: (e as Error).message.split("\n")[0] });
    }
  }
  return out;
}
