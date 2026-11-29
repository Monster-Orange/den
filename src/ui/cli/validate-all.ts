import * as fs from "fs";
import * as path from "path";
import { product } from "../../shared/product.js";
import { readCatalog } from "../../shared/environment-manager/catalog.js";
import {
  readWorkspacesFile,
  resolveServiceSource,
} from "../../shared/environment-manager/workspaces.js";
import {
  heldManifestsDir,
  overrideSuffix,
} from "../../shared/manifest/read-manifest.js";
import type { LayeredValidation } from "../../shared/manifest/validate-layers.js";

export interface RepoValidation {
  repo: string;
  checkout: string | null;
  workspaces: string[];
  source: string;
  note?: string;
  missing?: boolean;
  result: LayeredValidation;
}

function heldOnlyPath(repo: string): string {
  return path.join(heldManifestsDir(), ".held-only", repo);
}

function sourceOf(result: LayeredValidation): string {
  const base = result.layers.find(
    (l) => l.layer === "repo" || l.layer === "held",
  );
  const own = base?.layer === "repo" ? "own" : base ? "held" : "none";
  return result.layers.some((l) => l.layer === "override")
    ? `${own} + override`
    : own;
}

function heldKeys(): string[] {
  const dir = heldManifestsDir();
  if (!fs.existsSync(dir)) return [];
  const yml = product().manifestYml;
  const over = overrideSuffix();
  const keys = new Set<string>();
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith(over)) keys.add(name.slice(0, -over.length));
    else if (name.endsWith(yml)) keys.add(name.slice(0, -yml.length));
  }
  return [...keys].sort();
}

type Validate = (repoPath: string) => LayeredValidation;

function heldOnly(repo: string, validate: Validate): RepoValidation {
  const result = validate(heldOnlyPath(repo));
  return {
    repo,
    checkout: null,
    workspaces: [],
    source: sourceOf(result),
    result,
  };
}

export function validateAll(opts: {
  held?: boolean;
  validate: Validate;
}): RepoValidation[] {
  const { validate } = opts;
  if (opts.held)
    return heldKeys().map((k) => {
      const r = heldOnly(k, validate);
      const overrideOnly =
        r.result.layers.length > 0 &&
        r.result.layers.every((l) => l.layer === "override");
      return overrideOnly
        ? {
            ...r,
            source: "override",
            missing: true,
            note: "override only: its base is the repo's own manifest (not read with --held)",
          }
        : r;
    });

  const file = readWorkspacesFile();
  const catalog = readCatalog();
  const seen = new Map<
    string,
    { repo: string; path: string; workspaces: string[] }
  >();
  for (const [ws, config] of Object.entries(file.workspaces)) {
    for (const address of Object.keys(config.services ?? {})) {
      const src = resolveServiceSource(address, ws, config, catalog);
      const repo = src?.repoName ?? address.split("/")[0];
      const p = src?.repoPath ? path.resolve(src.repoPath) : "";
      const key = `${repo}\0${p}`;
      const hit = seen.get(key);
      if (hit) {
        if (!hit.workspaces.includes(ws)) hit.workspaces.push(ws);
      } else seen.set(key, { repo, path: p, workspaces: [ws] });
    }
  }

  const out: RepoValidation[] = [];
  const used = new Set<string>();
  for (const { repo, path: p, workspaces } of seen.values()) {
    used.add(repo);
    if (p && fs.existsSync(p)) {
      const result = validate(p);
      out.push({
        repo,
        checkout: p,
        workspaces,
        source: sourceOf(result),
        result,
        ...(result.layers.length === 0 ? { missing: true } : {}),
      });
      continue;
    }
    const held = heldOnly(repo, validate);
    out.push({
      ...held,
      checkout: p || null,
      workspaces,
      ...(held.result.layers.length
        ? { note: "held only, no checkout" }
        : { missing: true, note: "no checkout and no held manifest" }),
    });
  }
  for (const key of heldKeys())
    if (!used.has(key))
      out.push({ ...heldOnly(key, validate), note: "held, in no project" });
  return out;
}

export function validateAllFailed(results: RepoValidation[]): boolean {
  return results.some((r) => !r.missing && !r.result.valid);
}
