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

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

function exportTarget(v) {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") return exportTarget(v.default ?? v.import);
  return null;
}

export function aliasesFrom(root) {
  const out = [];
  const paths = readJson(path.join(root, "tsconfig.json"))?.compilerOptions
    ?.paths;
  for (const [spec, to] of Object.entries(paths ?? {}))
    if (!spec.includes("*") && to[0])
      out.push({ spec, to: path.posix.normalize(to[0]), prefix: false });
  const pkgDirs = [""];
  if (fs.existsSync(path.join(root, "packages")))
    for (const e of fs.readdirSync(path.join(root, "packages"), {
      withFileTypes: true,
    }))
      if (e.isDirectory()) pkgDirs.push(`packages/${e.name}`);
  for (const dir of pkgDirs) {
    const pkg = readJson(path.join(root, dir, "package.json"));
    if (!pkg?.name || !pkg.exports || typeof pkg.exports !== "object") continue;
    for (const [key, v] of Object.entries(pkg.exports)) {
      const to = exportTarget(v);
      if (!key.startsWith("./") || !to?.startsWith("./")) continue;
      const star = key.endsWith("/*") || key === "./*";
      if (star !== to.endsWith("*")) continue;
      const spec = pkg.name + key.slice(1).replace(/\*$/, "");
      const target = path.posix.join(dir || ".", to.replace(/\*$/, ""));
      out.push({
        spec,
        to: star ? target.replace(/\/?$/, "/") : target,
        prefix: star,
      });
    }
  }
  return out;
}

function aliased(spec, aliases) {
  const hit = aliases.find((a) =>
    a.prefix ? spec.startsWith(a.spec) : spec === a.spec,
  );
  if (!hit) return null;
  const to = hit.prefix ? hit.to + spec.slice(hit.spec.length) : hit.to;
  return to.startsWith("./") ? to.slice(2) : to;
}

function mapped(spec) {
  if (/^\/kit\/[^/]+\.js$/.test(spec))
    return "packages/den-ui/src/" + spec.slice(5);
  if (/^\/[a-z][a-z0-9-]*\/ui\/[^/]+\.js$/.test(spec)) return "src" + spec;
  if (/^\/[A-Za-z0-9_-]+\.js$/.test(spec)) return "src/ui/server/public" + spec;
  return null;
}

export function resolveSpecifier(from, spec, known, aliases = []) {
  const base = spec.startsWith(".")
    ? path.posix.join(path.posix.dirname(from), spec)
    : (aliased(spec, aliases) ?? mapped(spec));
  if (!base) return null;
  const stem = base.replace(/\.[cm]?[jt]sx?$/, "");
  const tries = [
    base,
    ...[".ts", ".tsx", ".js", ".mjs", ".cjs"].map((x) => stem + x),
  ];
  tries.push(`${base}/index.ts`, `${base}/index.js`);
  return tries.find((c) => known.has(c)) ?? null;
}

export function importersFrom(sources, aliases = []) {
  const known = new Set(Object.keys(sources));
  const importers = new Map();
  for (const [file, text] of Object.entries(sources))
    for (const m of text.matchAll(SPECIFIER)) {
      const target = resolveSpecifier(file, m[1], known, aliases);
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
