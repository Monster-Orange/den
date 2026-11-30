import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import { readManifest } from "../../projects/manifest/read-manifest.js";
import { readCatalog } from "../../projects/environment-manager/catalog.js";
import {
  listWorkspaceServices,
  readWorkspacesFile,
} from "../../projects/environment-manager/workspaces.js";
import type { RawManifest } from "../types/index.js";
import type { ApiOnlyArgs } from "./guardrails.js";
import { readDenConfig } from "../den-config.js";
import { writeFileAtomic } from "../atomic-write.js";
import { readStateJson } from "../state-backup.js";

export interface ApiOnlyService {
  name: string;
  project: string;
  containers: string[];
  volumes: string[];
  composeServices: string[];
  composeVolumes: string[];
  paths: string[];
  machine?: string;
}

export interface ApiOnlyRules {
  services: ApiOnlyService[];
  engines?: string[];
  engineDirs?: string[];
}

export function apiOnlyEngines(
  raw: unknown,
): Pick<ApiOnlyRules, "engines" | "engineDirs"> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as { clis?: unknown; dirs?: unknown };
  const strs = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const engines = strs(r.clis).filter((x) => /^[A-Za-z0-9._-]+$/.test(x));
  const engineDirs = strs(r.dirs).filter((x) => /^(~\/|\/)\S/.test(x));
  return {
    ...(engines.length ? { engines } : {}),
    ...(engineDirs.length ? { engineDirs } : {}),
  };
}

const COMPOSE_FILES = [
  "compose.yaml",
  "compose.yml",
  "docker-compose.yaml",
  "docker-compose.yml",
];

function composeNames(
  repo: string,
  m: RawManifest,
): {
  containers: string[];
  volumes: string[];
  composeServices: string[];
  composeVolumes: string[];
} {
  const containers: string[] = [];
  const volumes: string[] = [];
  const composeServices: string[] = [];
  const composeVolumes: string[] = [];
  const dir = path.resolve(repo, m.compose?.dir ?? ".");
  const files = m.compose?.files?.length
    ? m.compose.files.map((f) => path.resolve(dir, f))
    : COMPOSE_FILES.map((f) => path.join(dir, f));
  for (const f of files) {
    let doc: unknown;
    try {
      doc = yaml.parse(fs.readFileSync(f, "utf-8"));
    } catch {
      continue;
    }
    const d = (doc ?? {}) as {
      services?: Record<string, { container_name?: unknown }>;
      volumes?: Record<string, { name?: unknown } | null>;
    };
    for (const [key, svc] of Object.entries(d.services ?? {})) {
      composeServices.push(key);
      if (typeof svc?.container_name === "string")
        containers.push(svc.container_name);
    }
    for (const [key, v] of Object.entries(d.volumes ?? {})) {
      if (typeof v?.name === "string") volumes.push(v.name);
      else composeVolumes.push(key);
    }
  }
  return { containers, volumes, composeServices, composeVolumes };
}

const expandHome = (p: string, home: string): string =>
  p === "~" || p.startsWith("~/") ? path.join(home, p.slice(1)) : p;

export function apiOnlyService(
  repo: string,
  m: RawManifest | null,
  home: string = os.homedir(),
): ApiOnlyService | null {
  if (!m || m.agents !== "api_only") return null;
  const project = m.compose?.name ?? m.name;
  const names = composeNames(repo, m);
  return {
    name: m.name,
    project,
    ...names,
    paths: (m.data_paths ?? []).map((p) =>
      path.resolve(repo, expandHome(p, home)),
    ),
    ...(m.machine ? { machine: m.machine } : {}),
  };
}

function add(list: ApiOnlyService[], s: ApiOnlyService): void {
  const had = list.find((x) => x.name === s.name);
  if (!had) {
    list.push(s);
    return;
  }
  const u = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  had.containers = u(had.containers, s.containers);
  had.volumes = u(had.volumes, s.volumes);
  had.paths = u(had.paths, s.paths);
  had.composeServices = u(had.composeServices, s.composeServices);
  had.composeVolumes = u(had.composeVolumes, s.composeVolumes);
  had.machine ??= s.machine;
}

export function gatherApiOnly(
  read: (repo: string) => RawManifest | null = readManifest,
): ApiOnlyRules {
  const services: ApiOnlyService[] = [];
  let file;
  let catalog;
  try {
    file = readWorkspacesFile();
    catalog = readCatalog();
  } catch {
    return { services };
  }
  for (const [ws, cfg] of Object.entries(file.workspaces ?? {})) {
    let resolved;
    try {
      resolved = listWorkspaceServices(cfg, catalog, ws);
    } catch {
      continue;
    }
    for (const r of resolved) {
      const s = apiOnlyService(r.repoPath, read(r.repoPath));
      if (s) add(services, s);
    }
  }
  let extra = {};
  try {
    extra = apiOnlyEngines(readDenConfig().agents?.api_only_engines);
  } catch {
    /* empty */
  }
  return { services, ...extra };
}

export function apiOnlyFiles(stateDir: string): ApiOnlyArgs {
  return {
    rules: path.join(stateDir, "guardrails", "api-only.json"),
    audit: path.join(stateDir, "audit", "api-only.jsonl"),
  };
}

function legacyRulesFile(stateDir: string): string {
  return path.join(stateDir, "agents", "api-only.json");
}

export function writeApiOnlyRules(
  stateDir: string,
  rules: ApiOnlyRules = gatherApiOnly(),
): ApiOnlyArgs | null {
  const files = apiOnlyFiles(stateDir);
  fs.rmSync(legacyRulesFile(stateDir), { force: true });
  if (!rules.services.length) {
    fs.rmSync(files.rules, { force: true });
    return null;
  }
  fs.mkdirSync(path.dirname(files.rules), { recursive: true });
  writeFileAtomic(files.rules, `${JSON.stringify(rules, null, 2)}\n`, {
    mode: 0o600,
  });
  return files;
}

export function apiOnlyNames(stateDir: string): string[] {
  try {
    const read = readStateJson(stateDir, apiOnlyFiles(stateDir).rules);
    if (!read.ok) return [];
    const r = (read.value ?? {}) as { services?: { name?: unknown }[] };
    return (r.services ?? [])
      .map((s) => s?.name)
      .filter((n): n is string => typeof n === "string" && n.length > 0);
  } catch {
    return [];
  }
}

export function readApiOnlyAudit(
  stateDir: string,
  max = 50,
): Array<Record<string, unknown>> {
  let text = "";
  try {
    text = fs.readFileSync(apiOnlyFiles(stateDir).audit, "utf-8");
  } catch {
    return [];
  }
  const out: Array<Record<string, unknown>> = [];
  for (const line of text.trim().split("\n").slice(-max)) {
    try {
      out.push(JSON.parse(line) as Record<string, unknown>);
    } catch {
      /* empty */
    }
  }
  return out;
}
