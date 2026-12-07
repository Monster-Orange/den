#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTypeScript } from "./strip-comments.mjs";

export const CONFIG_FILE = ".arch-ratchet.json";
export const BASELINE_FILE = ".arch-baseline.json";
const CODE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SIZE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rs|go|css|svelte|vue)$/;
const RESOLVE_EXT = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
export const DEFAULTS = {
  include: ["src/**", "web/**", "scripts/**", "lib/**", "packages/**"],
  exclude: ["**/node_modules/**", "**/dist/**", "**/build/**", "**/coverage/**", "**/vendor/**", "**/*.d.ts", "**/*.min.*", "**/__fixtures__/**", "**/fixtures/**"],
  tests: ["**/*.test.*", "**/*.spec.*", "**/tests/**", "**/__tests__/**", "**/test_*.py", "**/*_test.py"],
  sizes: { fileSoft: 400, fileHard: 800, fnSoft: 60, fnHard: 120 },
  dup: { minTokens: 60 },
  domains: {},
  shared: [],
  tsconfig: null,
};

export function globToRegExp(g) {
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*" && g[i + 1] === "*") {
      if (g[i + 2] === "/") { re += "(?:.*/)?"; i += 2; } else { re += ".*"; i += 1; }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
const matcher = (globs) => { const rs = (globs ?? []).map(globToRegExp); return (p) => rs.some((r) => r.test(p)); };

function externalGlobs(g) {
  if (g === undefined) return [];
  const full = (x) => typeof x === "string" && /^(?:[\w-][\w.-]*\/)+\*\*$/.test(x);
  if (!Array.isArray(g) || !g.every(full)) throw new Error("external must be a list of globs, each a folder named in full then /** (vendor/pack/**)");
  return g;
}

export function loadConfig(text) {
  const j = text ? JSON.parse(text) : {};
  return {
    ...DEFAULTS, ...j,
    sizes: { ...DEFAULTS.sizes, ...(j.sizes ?? {}) },
    dup: { ...DEFAULTS.dup, ...(j.dup ?? {}) },
    data: j.data ?? [],
    exclude: [...DEFAULTS.exclude, ...(j.exclude ?? [])],
    external: externalGlobs(j.external),
    tests: j.tests ?? DEFAULTS.tests,
  };
}

export function nonBlankLines(src) {
  let n = 0;
  for (const l of src.split("\n")) if (l.trim() !== "") n++;
  return n;
}

export function functionSizes(ts, path, src) {
  const sf = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true, /x$/.test(path) ? ts.ScriptKind.TSX : undefined);
  const out = [];
  const K = ts.SyntaxKind;
  const kinds = new Set([K.FunctionDeclaration, K.FunctionExpression, K.ArrowFunction, K.MethodDeclaration, K.Constructor, K.GetAccessor, K.SetAccessor]);
  const visit = (n) => {
    if (kinds.has(n.kind) && n.body) {
      const a = sf.getLineAndCharacterOfPosition(n.body.getStart(sf)).line;
      const b = sf.getLineAndCharacterOfPosition(n.body.end).line;
      const body = src.slice(n.body.getStart(sf), n.body.end);
      out.push({ line: a + 1, lines: Math.max(1, nonBlankLines(body)), span: b - a + 1 });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

export function tokens(ts, src, path) {
  const sc = ts.createScanner(ts.ScriptTarget.Latest, true, /x$/.test(path) ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, src);
  const out = [];
  for (let k = sc.scan(); k !== ts.SyntaxKind.EndOfFileToken; k = sc.scan()) {
    out.push(sc.getTokenText());
    if (out.length > 2_000_000) break;
  }
  return withoutModuleLines(out);
}

const isStr = (t) => t !== undefined && /^["'`]/.test(t);
function withoutModuleLines(toks) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], n = toks[i + 1];
    const imp = t === "import" && n !== "(" && n !== ".";
    const exp = t === "export" && (n === "{" || n === "*" || (n === "type" && toks[i + 2] === "{"));
    if (!imp && !exp) { out.push(t); continue; }
    let j = i + 1;
    if (imp && isStr(n)) j = i + 1;
    else { while (j < toks.length && toks[j] !== ";" && !(toks[j] === "from" && isStr(toks[j + 1]))) j++; if (toks[j] !== "from") { out.push(t); continue; } j++; }
    if (toks[j + 1] === ";") j++;
    i = j;
  }
  return out;
}
const MODULE_STMT = /^[ \t]*(?:import[ \t]*["'][^"'\n]*["'];?|import\b[^;]*?\bfrom[ \t]*["'][^"'\n]*["'];?|export[ \t]+(?:type[ \t]+)?(?:\{[^}]*\}|\*(?:[ \t]+as[ \t]+\w+)?)[ \t]*from[ \t]*["'][^"'\n]*["'];?)/gm;

function hashTok(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function duplication(files, minTokens, groupOf = null) {
  const B = 1000003n, M = (1n << 61n) - 1n;
  let pw = 1n;
  for (let i = 0; i < minTokens - 1; i++) pw = (pw * B) % M;
  const seen = new Map();
  const ids = files.map((f) => f.toks.map(hashTok));
  for (let fi = 0; fi < files.length; fi++) {
    const t = ids[fi];
    if (t.length < minTokens) continue;
    let h = 0n;
    for (let i = 0; i < minTokens; i++) h = (h * B + BigInt(t[i])) % M;
    for (let i = 0; ; i++) {
      const key = h.toString(36);
      const at = seen.get(key);
      if (at === undefined) seen.set(key, [fi, i]);
      else if (at.length === 2) seen.set(key, [at[0], at[1], fi, i]);
      else at.push(fi, i);
      if (i + minTokens >= t.length) break;
      h = (h - (BigInt(t[i]) * pw) % M + M) % M;
      h = (h * B + BigInt(t[i + minTokens])) % M;
    }
  }
  const covered = files.map((f) => new Uint8Array(f.toks.length));
  const pairs = new Map();
  for (const at of seen.values()) {
    if (at.length < 4) continue;
    if (groupOf) { const g = groupOf(files[at[0]].path); if (g && at.every((v, k) => k % 2 || groupOf(files[v].path) === g) && new Set(at.filter((_, k) => k % 2 === 0)).size === at.length / 2) continue; }
    for (let k = 0; k < at.length; k += 2) {
      const c = covered[at[k]];
      for (let j = at[k + 1]; j < at[k + 1] + minTokens; j++) c[j] = 1;
    }
    for (let k = 2; k < at.length; k += 2) {
      const a = files[at[0]].path, b = files[at[k]].path;
      const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  let total = 0, dup = 0;
  const perFile = {};
  files.forEach((f, i) => {
    total += f.toks.length;
    let d = 0;
    for (const x of covered[i]) d += x;
    dup += d;
    if (d) perFile[f.path] = d;
  });
  const clusters = [...pairs.entries()].sort((x, y) => y[1] - x[1]).slice(0, 25).map(([k, n]) => { const [a, b] = k.split("\0"); return { a, b, windows: n }; });
  return { total, dup, pct: total ? Math.round((dup / total) * 10000) / 100 : 0, perFile, clusters };
}

export function importsOf(ts, path, src) {
  const info = ts.preProcessFile(src, true, true);
  const specs = info.importedFiles.map((f) => f.fileName);
  const re = /\bimport\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
  for (let m; (m = re.exec(src)); ) specs.push(m[1]);
  return [...new Set(specs)];
}

function tryBase(base, has) {
  const b = base.split("\\").join("/");
  const stem = b.replace(/\.(js|jsx|mjs|cjs)$/, "");
  const tries = [b, ...RESOLVE_EXT.map((e) => stem + e), ...RESOLVE_EXT.map((e) => `${b}/index${e}`)];
  for (const t of tries) if (has(t)) return t;
  return null;
}

function extendsFile(dir, root, e) {
  const json = (f) => (existsSync(f) ? f : existsSync(`${f}.json`) ? `${f}.json` : null);
  if (e.startsWith(".") || e.startsWith("/")) return json(resolve(dir, e));
  for (let d = dir; ; d = dirname(d)) {
    const f = join(d, "node_modules", e);
    const hit = json(f) ?? (existsSync(join(f, "tsconfig.json")) ? join(f, "tsconfig.json") : null);
    if (hit) return hit;
    if (d === root || d === dirname(d)) return null;
  }
}

export function tsPaths(root, ts, name = "tsconfig.json") {
  if (!ts || !name) return null;
  let baseUrl, paths, pathsDir;
  const seen = new Set();
  const visit = (file) => {
    if (!file || seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    let c;
    try { c = ts.parseConfigFileTextToJson(file, readFileSync(file, "utf-8")).config; } catch { return; }
    if (!c || typeof c !== "object") return;
    const co = c.compilerOptions ?? {};
    const dir = dirname(file);
    if (baseUrl === undefined && typeof co.baseUrl === "string") baseUrl = resolve(dir, co.baseUrl);
    if (paths === undefined && co.paths && typeof co.paths === "object" && !Array.isArray(co.paths)) { paths = co.paths; pathsDir = dir; }
    const ext = c.extends === undefined ? [] : Array.isArray(c.extends) ? c.extends : [c.extends];
    for (const e of [...ext].reverse()) if (typeof e === "string") visit(extendsFile(dir, root, e));
  };
  visit(resolve(root, name));
  if (paths === undefined && baseUrl === undefined) return null;
  return { root, baseUrl, paths: paths ?? null, pathsBase: baseUrl ?? pathsDir };
}

export function aliasesFor(root, ts, fixed = null) {
  if (!ts) return () => null;
  if (fixed) {
    const al = tsPaths(root, ts, fixed);
    return () => al;
  }
  const byDir = new Map();
  const near = (dir) => {
    if (byDir.has(dir)) return byDir.get(dir);
    const al = existsSync(join(root, dir, "tsconfig.json"))
      ? tsPaths(root, ts, join(dir, "tsconfig.json"))
      : dir === "." ? null : near(dirname(dir));
    byDir.set(dir, al);
    return al;
  };
  return (p) => near(dirname(p));
}

export function aliasTargets(spec, al) {
  if (!al || spec.startsWith(".") || spec.startsWith("/")) return [];
  const out = [];
  if (al.paths) {
    let best = Object.hasOwn(al.paths, spec) && !spec.includes("*") ? spec : null;
    let cap = "";
    if (best === null) {
      let len = -1;
      for (const k of Object.keys(al.paths)) {
        const i = k.indexOf("*");
        if (i < 0 || k.indexOf("*", i + 1) >= 0) continue;
        const pre = k.slice(0, i), suf = k.slice(i + 1);
        if (pre.length > len && spec.length >= pre.length + suf.length && spec.startsWith(pre) && spec.endsWith(suf)) {
          best = k; len = pre.length; cap = spec.slice(pre.length, spec.length - suf.length);
        }
      }
    }
    if (best !== null) for (const t of Array.isArray(al.paths[best]) ? al.paths[best] : []) if (typeof t === "string") out.push(resolve(al.pathsBase, t.replace("*", cap)));
  }
  if (al.baseUrl !== undefined) out.push(resolve(al.baseUrl, spec));
  return out
    .map((a) => relative(al.root, a).split("\\").join("/"))
    .filter((p) => p && !p.startsWith("..") && !/(^|\/)node_modules(\/|$)/.test(p));
}

export function resolveSpec(fromPath, spec, has, al = null) {
  if (spec.startsWith(".")) return tryBase(join(dirname(fromPath), spec), has);
  for (const b of aliasTargets(spec, al)) {
    const r = tryBase(b, has);
    if (r) return r;
  }
  return null;
}

export function sccs(nodes, edges) {
  let index = 0;
  const idx = new Map(), low = new Map(), on = new Set(), stack = [], out = [];
  for (const root of nodes) {
    if (idx.has(root)) continue;
    const work = [[root, 0]];
    idx.set(root, index); low.set(root, index); index++; stack.push(root); on.add(root);
    while (work.length) {
      const top = work[work.length - 1];
      const [v, i] = top;
      const next = edges.get(v) ?? [];
      if (i < next.length) {
        top[1]++;
        const w = next[i];
        if (!idx.has(w)) { idx.set(w, index); low.set(w, index); index++; stack.push(w); on.add(w); work.push([w, 0]); }
        else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
      } else {
        work.pop();
        if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
        if (low.get(v) === idx.get(v)) {
          const comp = [];
          let w;
          do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v);
          if (comp.length > 1) out.push(comp.sort());
        }
      }
    }
  }
  return out;
}

export function domainOf(cfg) {
  const list = Object.entries(cfg.domains ?? {}).map(([name, d]) => ({ name, m: matcher(d.paths ?? []), index: d.index ?? null }));
  const shared = matcher(cfg.shared);
  return (p) => {
    if (shared(p)) return { name: "shared", shared: true };
    for (const d of list) if (d.m(p)) return d;
    return null;
  };
}

export function measure(root, files, cfg, ts, all = null, groupOf = null) {
  const isTest = matcher(cfg.tests);
  const isData = matcher(cfg.data);
  const isExternal = matcher(cfg.external);
  const known = all ?? new Set(files);
  const set = new Set(files);
  const report = { files: {}, fileCycles: [], domainEdges: {}, breaks: {}, domainCycles: [], dup: null, pulledIn: [] };
  const code = [];
  const edges = new Map();
  const dom = domainOf(cfg);
  const aliasOf = aliasesFor(root, ts, cfg.tsconfig);
  const queue = [...files];
  const seenRows = new Map();
  for (let qi = 0; qi < queue.length; qi++) {
    const p = queue[qi];
    const src = readFileSync(join(root, p), "utf-8");
    const row = { lines: nonBlankLines(src) };
    if (CODE_EXT.test(p) && ts) {
      const fns = functionSizes(ts, p, src);
      row.fnOver = fns.filter((f) => f.lines > cfg.sizes.fnHard).length;
      row.fnMax = fns.reduce((m, f) => Math.max(m, f.lines), 0);
      const targets = [];
      for (const s of importsOf(ts, p, src)) {
        const r = resolveSpec(p, s, (x) => set.has(x) || known.has(x), aliasOf(p));
        if (!r || isExternal(r)) continue;
        targets.push(r);
        if (!set.has(r) && !isData(r)) { set.add(r); queue.push(r); if (!isTest(r)) report.pulledIn.push(r); }
      }
      edges.set(p, targets);
      row.src = src;
    }
    seenRows.set(p, row);
  }
  const reached = new Set(queue.filter((p) => !isTest(p) && !isData(p)));
  const walk = [...reached];
  while (walk.length) {
    const p = walk.pop();
    for (const t of edges.get(p) ?? []) if (!reached.has(t) && !isData(t)) { reached.add(t); walk.push(t); if (isTest(t)) report.pulledIn.push(t); }
  }
  for (const p of reached) {
    const row = seenRows.get(p);
    if (!row) continue;
    if (row.src !== undefined) code.push({ path: p, toks: tokens(ts, row.src, p) });
    const { src, ...keep } = row;
    report.files[p] = keep;
  }
  const nodes = [...reached].filter((p) => edges.has(p));
  const prodEdges = new Map(nodes.map((p) => [p, (edges.get(p) ?? []).filter((t) => reached.has(t))]));
  report.fileCycles = sccs(nodes, prodEdges);
  const dgraph = new Map();
  for (const [from, tos] of prodEdges) {
    const a = dom(from);
    if (!a) continue;
    for (const to of tos) {
      const b = dom(to);
      if (!b || b.name === a.name) continue;
      const key = `${a.name}->${b.name}`;
      report.domainEdges[key] = (report.domainEdges[key] ?? 0) + 1;
      if (!b.shared) {
        if (!dgraph.has(a.name)) dgraph.set(a.name, new Set());
        dgraph.get(a.name).add(b.name);
      }
      const bad = (a.shared && !b.shared) || (!b.shared && b.index && to !== b.index) || (!b.shared && !b.index);
      if (bad) report.breaks[key] = (report.breaks[key] ?? 0) + 1;
    }
  }
  const dn = [...dgraph.keys()];
  report.domainCycles = sccs(dn, new Map(dn.map((k) => [k, [...dgraph.get(k)]])));
  report.dup = duplication(code, cfg.dup.minTokens, groupOf);
  return report;
}

export function toBaseline(r, cfg) {
  const S = cfg.sizes;
  const files = {};
  for (const [p, row] of Object.entries(r.files)) {
    if (row.lines <= S.fileSoft && !(row.fnMax > S.fnSoft)) continue;
    files[p] = { lines: row.lines, ...(row.fnOver ? { fnOver: row.fnOver } : {}), ...(row.fnMax !== undefined ? { fnMax: row.fnMax } : {}) };
  }
  return {
    v: 1,
    files,
    cycleFiles: r.fileCycles.flat().sort(),
    breaks: r.breaks,
    domainCycles: r.domainCycles.map((c) => c.join(" <-> ")),
    dupPct: r.dup.pct,
  };
}

export function compare(r, base, cfg) {
  const S = cfg.sizes;
  const errors = [], warnings = [];
  for (const [p, row] of Object.entries(r.files)) {
    const was = base.files?.[p];
    const capLines = was ? Math.max(was.lines ?? 0, S.fileHard) : S.fileHard;
    if (row.lines > capLines) errors.push(`file size: ${p} has ${row.lines} lines (cap ${capLines}${was && was.lines > S.fileHard ? ", today's size: it may only shrink" : ""})`);
    else if (row.lines > S.fileSoft && (!was || row.lines > (was.lines ?? 0))) warnings.push(`file size: ${p} has ${row.lines} lines (soft limit ${S.fileSoft})`);
    if (row.fnMax !== undefined) {
      const capOver = was?.fnOver ?? 0;
      const capMax = Math.max(was?.fnMax ?? 0, S.fnHard);
      if ((row.fnOver ?? 0) > capOver) errors.push(`function size: ${p} has ${row.fnOver} functions over ${S.fnHard} lines (cap ${capOver})`);
      else if (row.fnMax > capMax) errors.push(`function size: ${p} has a ${row.fnMax}-line function (cap ${capMax})`);
      else if (row.fnMax > S.fnSoft && row.fnMax > (was?.fnMax ?? 0)) warnings.push(`function size: ${p} has a ${row.fnMax}-line function (soft limit ${S.fnSoft})`);
    }
  }
  const wasInCycle = new Set(base.cycleFiles ?? []);
  const newCycles = r.fileCycles.filter((c) => c.some((f) => !wasInCycle.has(f)));
  if (newCycles.length) {
    const fresh = newCycles.flat().filter((f) => !wasInCycle.has(f));
    errors.push(`import cycles: ${fresh.length} files are in a cycle they weren't in at the base`);
    for (const c of newCycles.slice(0, 5)) errors.push(`  cycle: ${c.slice(0, 6).join(" -> ")}${c.length > 6 ? ` (+${c.length - 6})` : ""}`);
  }
  for (const [k, n] of Object.entries(r.breaks)) {
    const cap = base.breaks?.[k] ?? 0;
    if (n > cap) errors.push(`boundary: ${k} has ${n} imports past the other domain's index${k.startsWith("shared->") ? " (shared/ never imports a domain)" : ""} (cap ${cap})`);
  }
  const known = (base.domainCycles ?? []).map((s) => new Set(s.split(" <-> ")));
  for (const c of r.domainCycles) {
    if (!known.some((k) => c.every((d) => k.has(d)))) errors.push(`domain cycle: ${c.join(" <-> ")}`);
  }
  if (r.dup.pct > (base.dupPct ?? 0) + 1e-9) {
    errors.push(`duplication: ${r.dup.pct}% of code tokens are in repeated runs of ${cfg.dup.minTokens}+ tokens (cap ${base.dupPct ?? 0}%)`);
    for (const c of r.dup.clusters.slice(0, 5)) errors.push(`  ${c.a} ~ ${c.b} (${c.windows} windows)`);
  }
  return { errors, warnings };
}

function git(args, cwd) { return execFileSync("git", args, { cwd, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 }); }
function gitShow(rev, path, cwd) { try { return git(["show", `${rev}:${path}`], cwd); } catch { return null; } }

export function listFiles(root, cfg) {
  const inc = matcher(cfg.include), exc = matcher([...cfg.exclude, ...cfg.external]), data = matcher(cfg.data);
  const tracked = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], root).split("\0").filter(Boolean).filter((p) => existsSync(join(root, p)));
  const all = new Set(tracked.filter((p) => CODE_EXT.test(p) && !/(^|\/)node_modules\//.test(p)));
  return { files: tracked.filter((p) => SIZE_EXT.test(p) && inc(p) && !exc(p) && !data(p)), all };
}

export function hiddenMoves(root, mb, cfg) {
  const inc = matcher(cfg.include), exc = matcher([...cfg.exclude, ...cfg.external]), data = matcher(cfg.data), test = matcher(cfg.tests);
  const counted = (p) => SIZE_EXT.test(p) && inc(p) && !exc(p) && !data(p) && !test(p);
  const out = [];
  for (const row of git(["diff", "--name-status", "-M", mb, "HEAD"], root).split("\n").filter(Boolean)) {
    const [st, from, to] = row.split("\t");
    if (st.startsWith("R") && counted(from) && !counted(to)) out.push(`${from} -> ${to}`);
  }
  return out;
}

const MOVE_SHARE = 0.9;
const REL_SPEC = /(["'`])\.\.?\/[^"'`\n]*\1/g;
const sameAfterMove = (t) => t.replace(REL_SPEC, '"<rel>"').replace(/^export\s+(?:default\s+)?/, "");
const significant = (l) => { const t = sameAfterMove(l.trim()); return t.length >= 10 && /[A-Za-z0-9]/.test(t) ? t : null; };
const pathLines = (src) => {
  let n = 0;
  for (const m of src.match(MODULE_STMT) ?? []) if (/["']\.\.?\//.test(m)) n += m.split("\n").length;
  const code = src.replace(MODULE_STMT, "");
  const inCode = (code.match(/^.*(["'`])\.\.?\/[^"'`\n]*\1.*$/gm) ?? []).length;
  return { file: n + inCode, fn: inCode };
};

export function movedFiles(root, mb, cfg, base) {
  const inc = matcher(cfg.include), exc = matcher([...cfg.exclude, ...cfg.external]), data = matcher(cfg.data), test = matcher(cfg.tests);
  const counted = (p) => SIZE_EXT.test(p) && inc(p) && !exc(p) && !data(p) && !test(p);
  const removed = new Map();
  const added = [];
  let file = null;
  for (const l of git(["diff", "--no-renames", "--no-color", "-U0", mb, "HEAD"], root).split("\n")) {
    if (l.startsWith("--- ")) { file = l.startsWith("--- a/") ? l.slice(6) : null; continue; }
    if (l.startsWith("+++ ")) { if (file === null && l.startsWith("+++ b/") && counted(l.slice(6))) added.push(l.slice(6)); continue; }
    if (file && counted(file) && l.startsWith("-")) { const s = significant(l.slice(1)); if (s) removed.set(s, [...(removed.get(s) ?? []), file]); }
  }
  const out = [];
  for (const p of added) {
    if (base.files?.[p] || !existsSync(join(root, p))) continue;
    const text = readFileSync(join(root, p), "utf-8");
    const sig = text.replace(MODULE_STMT, "").split("\n").map(significant).filter(Boolean);
    const score = new Map();
    for (const s of sig) for (const f of new Set(removed.get(s) ?? [])) score.set(f, (score.get(f) ?? 0) + 1);
    const rank = (f) => -(score.get(f) ?? 0);
    const from = new Map();
    for (const s of sig) {
      const q = removed.get(s);
      if (!q?.length) continue;
      let k = 0;
      for (let i = 1; i < q.length; i++) if (rank(q[i]) < rank(q[k])) k = i;
      const f = q.splice(k, 1)[0];
      from.set(f, (from.get(f) ?? 0) + 1);
    }
    const moved = [...from.values()].reduce((a, b) => a + b, 0);
    if (!sig.length || moved / sig.length < MOVE_SHARE) continue;
    const [top, held] = [...from.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    const main = held * 2 > moved ? top : null;
    out.push({ path: p, from: [...from.keys()].sort(), main, moved, of: sig.length, slack: pathLines(text) });
  }
  return out;
}

export function groupBudget(r, base, moves, cfg) {
  const S = cfg.sizes, parent = new Map(), errors = [];
  const find = (x) => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x; };
  const join = (a, b) => { const ra = find(a), rb = find(b); if (!parent.has(ra)) parent.set(ra, ra); if (ra !== rb) parent.set(rb, ra); };
  for (const mv of moves) for (const f of mv.from) { if (!parent.has(f)) parent.set(f, f); join(f, mv.path); }
  const groups = new Map();
  for (const x of parent.keys()) { const g = find(x); groups.set(g, [...(groups.get(g) ?? []), x]); }
  const pieces = new Set(moves.map((m) => m.path));
  for (const members of groups.values()) {
    const sources = members.filter((m) => !pieces.has(m)).sort();
    const name = sources.join(", ");
    const over = (lines) => Math.max(0, (lines ?? 0) - S.fileHard);
    const slack = moves.filter((m) => members.includes(m.path)).reduce((n, m) => n + (m.slack?.file ?? 0), 0);
    const capOver = sources.reduce((n, s) => n + over(base.files?.[s]?.lines), 0) + slack;
    const nowOver = members.reduce((n, m) => n + over(r.files[m]?.lines), 0);
    if (nowOver > capOver) errors.push(`moved code: ${name} and its pieces are ${nowOver} lines over ${S.fileHard} (cap ${capOver} at the base)`);
    const capFn = sources.reduce((n, s) => n + (base.files?.[s]?.fnOver ?? 0), 0);
    const nowFn = members.reduce((n, m) => n + (r.files[m]?.fnOver ?? 0), 0);
    if (nowFn > capFn) errors.push(`moved code: ${name} and its pieces have ${nowFn} functions over ${S.fnHard} lines (cap ${capFn} at the base)`);
  }
  return errors;
}

export function inheritCaps(moves, base, cfg) {
  const S = cfg.sizes, files = { ...base.files }, cyc = new Set(base.cycleFiles ?? []);
  for (const mv of moves) {
    const rows = mv.from.map((f) => base.files?.[f] ?? {});
    const fnOver = rows.reduce((n, r) => n + (r.fnOver ?? 0), 0);
    const fnMax = Math.max(0, ...rows.map((r) => r.fnMax ?? 0));
    const slack = mv.slack ?? { file: 0, fn: 0 };
    mv.cap = Math.max(S.fileHard, ...rows.map((r) => r.lines ?? 0)) + slack.file;
    files[mv.path] = { lines: mv.cap, ...(fnOver ? { fnOver } : {}), ...(fnMax ? { fnMax: fnMax + slack.fn } : {}) };
    if (mv.from.some((f) => cyc.has(f))) cyc.add(mv.path);
  }
  return { ...base, files, cycleFiles: [...cyc] };
}

function parse(argv) {
  const o = { mode: null, base: null, json: false, top: 15 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check" || a === "--baseline" || a === "--report") o.mode = a.slice(2);
    else if (a === "--base") o.base = argv[++i];
    else if (a === "--json") o.json = true;
    else if (a === "--top") o.top = Number(argv[++i]);
    else throw new Error(`unknown flag ${a}`);
  }
  if (!o.mode) throw new Error("usage: arch-ratchet.mjs --check [--base <rev>] | --baseline | --report [--json] [--top N]");
  return o;
}

export function main(argv = process.argv.slice(2), cwd = process.cwd()) {
  const o = parse(argv);
  const root = git(["rev-parse", "--show-toplevel"], cwd).trim();
  let cfgText = existsSync(join(root, CONFIG_FILE)) ? readFileSync(join(root, CONFIG_FILE), "utf-8") : null;
  let baseText = existsSync(join(root, BASELINE_FILE)) ? readFileSync(join(root, BASELINE_FILE), "utf-8") : null;
  const ownBaseText = baseText;
  if (o.base) {
    const mb = git(["merge-base", o.base, "HEAD"], root).trim();
    cfgText = gitShow(mb, CONFIG_FILE, root);
    baseText = gitShow(mb, BASELINE_FILE, root);
    console.log(`arch-ratchet: config and baseline from the merge-base ${mb.slice(0, 12)}`);
  }
  const cfg = loadConfig(cfgText);
  let ts = null;
  try { ts = loadTypeScript(root); } catch { console.log("arch-ratchet: typescript not found, so only file sizes are checked"); }
  const { files, all } = listFiles(root, cfg);
  let r = measure(root, files, cfg, ts, all);
  const moves = o.base ? hiddenMoves(root, git(["merge-base", o.base, "HEAD"], root).trim(), cfg) : [];
  if (o.mode === "baseline") {
    writeFileSync(join(root, BASELINE_FILE), JSON.stringify(toBaseline(r, cfg), null, 1) + "\n");
    console.log(`arch-ratchet: wrote ${BASELINE_FILE} (${files.length} files)`);
    return summary(r, cfg), 0;
  }
  if (o.mode === "report") {
    if (o.json) console.log(JSON.stringify(r.dup ? { ...r, dup: { ...r.dup, perFile: undefined } } : r, null, 1));
    else report(r, cfg, o.top);
    return 0;
  }
  if (baseText === null) { console.log(`arch-ratchet: no ${BASELINE_FILE}${o.base ? " at the merge-base" : ""}; run --baseline and commit it in its own PR`); return 1; }
  let base = JSON.parse(baseText);
  const base0 = base;
  const notes = [], extra = [];
  let movedList = [];
  if (o.base) {
    const mv = movedFiles(root, git(["merge-base", o.base, "HEAD"], root).trim(), cfg, base);
    movedList = mv;
    base = inheritCaps(mv, base, cfg);
    const src = new Map(mv.map((x) => [x.path, x.main ? [x.main] : x.from]));
    if (mv.length) {
      const grp = new Map();
      for (const x of mv) if (x.from.length === 1) { grp.set(x.path, x.from[0]); grp.set(x.from[0], x.from[0]); }
      r = measure(root, files, cfg, ts, all, (p) => grp.get(p) ?? null);
    }
    const was = new Set(base.cycleFiles);
    for (const c of r.fileCycles) {
      const fresh = c.filter((f) => !was.has(f));
      const roots = new Set(fresh.flatMap((f) => src.get(f) ?? ["?"]));
      if (fresh.length && roots.size === 1 && !roots.has("?")) { base.cycleFiles.push(...fresh); notes.push(`moved code: ${fresh.join(", ")} import each other, as parts of ${[...roots][0]} did`); }
    }
    const own = ownBaseText ? JSON.parse(ownBaseText).files ?? {} : {};
    for (const x of mv) {
      notes.push(`moved code: ${x.path} from ${x.from.join(", ")} (${x.moved} of ${x.of} lines; cap ${x.cap})`);
      const row = r.files[x.path];
      const needs = row && (row.lines > cfg.sizes.fileSoft || row.fnMax > cfg.sizes.fnSoft);
      if (needs && !own[x.path]) extra.push(`moved code: ${x.path} is over the soft limits and not in ${BASELINE_FILE}; run --baseline and commit it with the move`);
      else if (needs && own[x.path].lines !== row.lines) extra.push(`moved code: ${x.path} has ${row.lines} lines but ${BASELINE_FILE} says ${own[x.path].lines}; run --baseline again`);
    }
  }
  extra.push(...externalChecks(root, cfg, ts, all, o.base ? git(["merge-base", o.base, "HEAD"], root).trim() : null));
  const { errors, warnings } = compare(r, base, cfg);
  errors.push(...extra, ...(o.base ? groupBudget(r, base0, movedList, cfg) : []));
  for (const n of notes) console.log(n);
  for (const m of moves) errors.push(`moved out of the count: ${m} (an excluded, data or test path; land that in its own PR)`);
  for (const w of warnings) console.log(`warn ${w}`);
  for (const e of errors) console.log(`FAIL ${e}`);
  summary(r, cfg);
  return errors.length ? 1 : 0;
}

const PIN = "SHA256SUMS";

export function externalChecks(root, cfg, ts, all, mb) {
  const errors = [];
  const isExternal = matcher(cfg.external);
  if (ts) {
    const aliasOf = aliasesFor(root, ts, cfg.tsconfig);
    for (const p of [...all].filter((x) => isExternal(x) && CODE_EXT.test(x)).sort()) {
      for (const sp of importsOf(ts, p, readFileSync(join(root, p), "utf-8"))) {
        const r = resolveSpec(p, sp, (x) => all.has(x), aliasOf(p));
        if (r && !isExternal(r)) errors.push(`external: ${p} imports ${r}; an external folder imports only external code`);
      }
    }
  }
  if (!mb) return errors;
  const headText = existsSync(join(root, CONFIG_FILE)) ? readFileSync(join(root, CONFIG_FILE), "utf-8") : null;
  const added = loadConfig(headText).external.filter((g) => !cfg.external.includes(g));
  if (added.length) {
    const inc = matcher(cfg.include), exc = matcher([...cfg.exclude, ...cfg.external]), data = matcher(cfg.data), test = matcher(cfg.tests);
    const counted = git(["ls-tree", "-r", "-z", "--name-only", mb], root).split("\0").filter((p) => p && SIZE_EXT.test(p) && inc(p) && !exc(p) && !data(p) && !test(p));
    for (const g of added) {
      const hit = counted.filter((p) => globToRegExp(g).test(p)).sort();
      if (hit.length) errors.push(`external: "${g}" would take counted files out of the count: ${hit.slice(0, 5).join(", ")}${hit.length > 5 ? `, and ${hit.length - 5} more` : ""}`);
    }
  }
  for (const g of [...cfg.external, ...added]) {
    const dir = g.slice(0, -3);
    const names = (args) => git(args, root).split("\0").filter(Boolean);
    const changed = [...new Set([...names(["diff", "-z", "--name-only", mb, "--", dir]), ...names(["ls-files", "-z", "--others", "--exclude-standard", "--", dir])])].sort();
    const held = names(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", dir]).filter((p) => existsSync(join(root, p)));
    if (!changed.length && !(added.includes(g) && held.length)) continue;
    for (const f of changed) console.log(`external changed: ${f}`);
    const pin = join(root, dir, PIN);
    if (!existsSync(pin)) { errors.push(`external: ${dir}/${PIN} is missing; a changed external folder lists each file's sha256 there`); continue; }
    const sums = new Map();
    for (const line of readFileSync(pin, "utf-8").split("\n").filter(Boolean)) {
      const m = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line);
      if (!m) { errors.push(`external: ${dir}/${PIN} has a line that isn't "<sha256>  <file>": ${line}`); continue; }
      sums.set(m[2], m[1]);
    }
    const present = names(["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", dir]).filter((p) => existsSync(join(root, p)) && p !== `${dir}/${PIN}`);
    for (const p of present.sort()) {
      const rel = p.slice(dir.length + 1);
      const want = sums.get(rel);
      if (!want) errors.push(`external: ${p} isn't listed in ${dir}/${PIN}`);
      else if (createHash("sha256").update(readFileSync(join(root, p))).digest("hex") !== want) errors.push(`external: ${p} doesn't match its sha256 in ${dir}/${PIN}`);
    }
    const have = new Set(present.map((p) => p.slice(dir.length + 1)));
    for (const f of sums.keys()) if (!have.has(f)) errors.push(`external: ${dir}/${PIN} lists ${f}, which isn't there`);
  }
  return errors;
}

function summary(r, cfg) {
  const rows = Object.values(r.files);
  const over = rows.filter((x) => x.lines > cfg.sizes.fileHard).length;
  const soft = rows.filter((x) => x.lines > cfg.sizes.fileSoft).length;
  const fnOver = rows.reduce((n, x) => n + (x.fnOver ?? 0), 0);
  const cyc = r.fileCycles.reduce((n, c) => n + c.length, 0);
  const breaks = Object.values(r.breaks).reduce((a, b) => a + b, 0);
  console.log(`arch-ratchet: ${rows.length} files; ${over} over ${cfg.sizes.fileHard} lines, ${soft} over ${cfg.sizes.fileSoft}; ${fnOver} functions over ${cfg.sizes.fnHard} lines; ${cyc} files in import cycles; ${breaks} boundary breaks; ${r.domainCycles.length} domain cycles; duplication ${r.dup.pct}%`);
}

function report(r, cfg, top) {
  summary(r, cfg);
  const big = Object.entries(r.files).sort((a, b) => b[1].lines - a[1].lines).slice(0, top);
  console.log("largest files:");
  for (const [p, x] of big) console.log(`  ${x.lines}\t${p}`);
  console.log("most duplicated pairs:");
  for (const c of r.dup.clusters.slice(0, top)) console.log(`  ${c.windows}\t${c.a} ~ ${c.b}`);
  if (Object.keys(r.domainEdges).length) {
    console.log("domain imports (breaks in brackets):");
    for (const [k, n] of Object.entries(r.domainEdges).sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${k}${r.breaks[k] ? ` [${r.breaks[k]}]` : ""}`);
  }
  for (const c of r.domainCycles) console.log(`domain cycle: ${c.join(" <-> ")}`);
}

const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
const self = real(fileURLToPath(import.meta.url));
if (process.argv[1] && real(process.argv[1]) === self) {
  try { process.exitCode = main(); } catch (e) { console.error(`arch-ratchet: ${e.message}`); process.exitCode = 2; }
}
