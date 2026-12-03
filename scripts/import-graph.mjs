import * as fs from "node:fs";
import * as path from "node:path";

export const GRAPH_ROOTS = ["tests", "src", "packages", "scripts", "bin"];
const CODE = /\.(?:[cm]?[jt]s|tsx)$/;
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+|\bjest\.(?:mock|unstable_mockModule|requireActual)\s*\(\s*)["'`]([^"'`\n]+)["'`]/g;

function walk(root, dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(root, p, out);
    else if (CODE.test(e.name))
      out.push(path.relative(root, p).split(path.sep).join("/"));
  }
  return out;
}

function mapped(spec) {
  if (/^\/kit\/[^/]+\.js$/.test(spec))
    return "packages/den-ui/src/" + spec.slice(5);
  if (/^\/[a-z][a-z0-9-]*\/ui\/[^/]+\.js$/.test(spec)) return "src" + spec;
  if (/^\/[A-Za-z0-9_-]+\.js$/.test(spec)) return "src/ui/server/public" + spec;
  return null;
}

export function resolveSpecifier(from, spec, known) {
  const base = spec.startsWith(".")
    ? path.posix.join(path.posix.dirname(from), spec)
    : mapped(spec);
  if (!base) return null;
  const stem = base.replace(/\.[cm]?[jt]sx?$/, "");
  const tries = [
    base,
    ...[".ts", ".tsx", ".js", ".mjs", ".cjs"].map((x) => stem + x),
  ];
  tries.push(`${base}/index.ts`, `${base}/index.js`);
  return tries.find((c) => known.has(c)) ?? null;
}

export function importersFrom(sources) {
  const known = new Set(Object.keys(sources));
  const importers = new Map();
  for (const [file, text] of Object.entries(sources))
    for (const m of text.matchAll(SPECIFIER)) {
      const target = resolveSpecifier(file, m[1], known);
      if (!target || target === file) continue;
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(file);
    }
  return importers;
}

export function readSources(root) {
  const files = GRAPH_ROOTS.filter((r) =>
    fs.existsSync(path.join(root, r)),
  ).flatMap((r) => walk(root, path.join(root, r), []));
  return Object.fromEntries(
    files.map((f) => [f, fs.readFileSync(path.join(root, f), "utf-8")]),
  );
}

export function importersWithin(changed, importers, depth) {
  const seen = new Set(changed);
  let frontier = [...changed];
  for (let d = 0; d < depth && frontier.length > 0; d++) {
    const next = [];
    for (const f of frontier)
      for (const i of importers.get(f) ?? [])
        if (!seen.has(i)) {
          seen.add(i);
          next.push(i);
        }
    frontier = next;
  }
  return seen;
}

const PLAYWRIGHT = /^(?:playwright|playwright-core|@playwright\/test)(?:\/|$)/;

export function importsPackage(text, pattern = PLAYWRIGHT) {
  for (const m of text.matchAll(SPECIFIER)) if (pattern.test(m[1])) return true;
  return false;
}

export function testsReachingPlaywright(sources, tests) {
  const seeds = Object.keys(sources).filter((f) => importsPackage(sources[f]));
  const reached = importersWithin(seeds, importersFrom(sources), Infinity);
  return tests.filter((t) => t.endsWith(".browser.test.ts") || reached.has(t));
}
