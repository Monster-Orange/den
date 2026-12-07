#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync, statSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OK = /mo-lint-ok:[ \t]*\S/;
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".venv", "__pycache__"]);

export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      re += `(?:${glob.slice(i + 1, end).split(",").map((s) => s.replace(/[.+^$()|[\]\\]/g, "\\$&")).join("|")})`;
      i = end;
    } else re += c.replace(/[.+?^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export async function loadRules(file = join(HERE, "rules.json")) {
  const { rules, exclude = [] } = JSON.parse(readFileSync(file, "utf-8"));
  const ex = exclude.map(globToRegExp);
  const out = [];
  for (const r of rules) {
    const rule = { ...r, globs: (r.files ?? []).map(globToRegExp) };
    if (r.kind === "line") rule.re = new RegExp(r.pattern, r.flags ?? "");
    if (r.kind === "pr-text") rule.re = new RegExp(r.pattern, "gi");
    if (r.unless_file) rule.unless = new RegExp(r.unless_file);
    if (r.kind === "module") rule.check = (await import(pathToFileURL(join(HERE, r.module)).href)).check;
    if (r.kind === "ratchet") ({ count: rule.count, fresh: rule.fresh } = await import(pathToFileURL(join(HERE, r.module)).href));
    out.push(rule);
  }
  return { rules: out, excluded: (p) => ex.some((e) => e.test(p)) };
}

function* walk(root, dir = root) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const s = statSync(p, { throwIfNoEntry: false });
    if (!s) continue;
    if (s.isDirectory()) yield* walk(root, p);
    else if (s.isFile() && s.size < 2_000_000) yield relative(root, p).replaceAll("\\", "/");
  }
}

export function tracked(root) {
  try {
    const out = execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf-8", maxBuffer: 256 << 20 });
    return out.split("\0").filter(Boolean);
  } catch {
    return [...walk(root)];
  }
}

const SHA = /^[0-9a-f]{40}$/;

export function baseConfig(root, base) {
  let text;
  try {
    text = execFileSync("git", ["-C", root, "show", `${base}:.guardrail-lint.json`], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return {};
  }
  let cfg;
  try { cfg = JSON.parse(text); } catch (e) { throw new Error(`.guardrail-lint.json: ${e.message}`); }
  if (cfg.since !== undefined && !SHA.test(String(cfg.since))) throw new Error(".guardrail-lint.json: since must be one full 40-hex commit SHA");
  if (cfg.on !== undefined && !(Array.isArray(cfg.on) && cfg.on.every((id) => typeof id === "string")))
    throw new Error(".guardrail-lint.json: on must be a list of rule ids");
  const top = (g) => typeof g === "string" && /^(?!\.\.?\/)[\w.-]+\/./.test(g);
  if (cfg.exclude !== undefined && !(Array.isArray(cfg.exclude) && cfg.exclude.every(top)))
    throw new Error(".guardrail-lint.json: exclude must be a list of globs, each starting with a folder named in full (vendor/pack/**)");
  if (cfg.generated !== undefined && !(Array.isArray(cfg.generated) && cfg.generated.every(top)))
    throw new Error(".guardrail-lint.json: generated must be a list of globs, each starting with a folder named in full (src/gen/**)");
  return cfg;
}

const MOVES = ["-M30%", "-C30%"];

const BLOCK = { lines: 3, chars: 20, tries: 32 };

function linesAddedSince(git, from) {
  const diff = git("diff", "-U0", "--no-color", "--no-ext-diff", ...MOVES, from, "HEAD");
  const files = new Map();
  const runs = { "-": [], "+": [] };
  let head = false, copy = false, oldPath = null, newPath = null, run = null, n = { "-": 0, "+": 0 };
  for (const l of diff.split("\n")) {
    if (l.startsWith("diff --git ")) { head = true; copy = false; oldPath = newPath = run = null; continue; }
    if (head && l.startsWith("copy from ")) copy = true;
    if (head && l.startsWith("--- ")) { oldPath = l === "--- /dev/null" ? null : l.slice(6); continue; }
    if (head && l.startsWith("+++ ")) {
      newPath = l === "+++ /dev/null" ? null : l.slice(6);
      if (newPath && !files.has(newPath)) files.set(newPath, new Set());
      continue;
    }
    if (l.startsWith("@@")) {
      head = false;
      run = null;
      const m = /-(\d+)(?:,\d+)? \+(\d+)/.exec(l);
      n = { "-": Number(m[1]), "+": Number(m[2]) };
      continue;
    }
    const side = l[0];
    if (head || (side !== "-" && side !== "+")) continue;
    const path = side === "-" ? (copy ? null : oldPath) : newPath;
    if (!path) continue;
    if (!run || run.side !== side) runs[side].push((run = { side, path, lines: [] }));
    run.lines.push({ n: n[side]++, key: l.slice(1).trim() });
    if (side === "+") files.get(path).add(run.lines.at(-1).n);
  }
  const removedAt = new Map();
  for (const r of runs["-"]) r.lines.forEach((x, i) => {
    if (!x.key) return;
    const list = removedAt.get(x.key) ?? removedAt.set(x.key, { head: null, tail: null }).get(x.key);
    x.node = { r, i, list, prev: list.tail, next: null };
    if (list.tail) list.tail.next = x.node;
    else list.head = x.node;
    list.tail = x.node;
  });
  const used = new Set();
  const take = (x) => {
    used.add(x);
    const nd = x.node;
    if (!nd) return;
    if (nd.prev) nd.prev.next = nd.next;
    else nd.list.head = nd.next;
    if (nd.next) nd.next.prev = nd.prev;
    else nd.list.tail = nd.prev;
  };
  for (const r of runs["+"]) {
    for (let i = 0; i < r.lines.length; ) {
      let best = 0, at = null;
      for (let nd = removedAt.get(r.lines[i].key)?.head, tries = 0; nd && tries < BLOCK.tries && best < r.lines.length - i; nd = nd.next, tries++) {
        const { r: o, i: j } = nd;
        let k = 0;
        while (i + k < r.lines.length && j + k < o.lines.length && !used.has(o.lines[j + k]) && r.lines[i + k].key === o.lines[j + k].key) k++;
        if (k > best) [best, at] = [k, [o, j]];
      }
      const block = r.lines.slice(i, i + best);
      if (best < BLOCK.lines || block.map((x) => x.key).join("").replace(/\W/g, "").length < BLOCK.chars) { i++; continue; }
      for (let k = 0; k < best; k++) take(at[0].lines[at[1] + k]);
      for (const x of block) files.get(r.path).delete(x.n);
      i += best;
    }
  }
  return files;
}

export function addedLines(root, base) {
  const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf-8", maxBuffer: 256 << 20 });
  const is = (a, b) => { try { git("merge-base", "--is-ancestor", a, b); return true; } catch { return false; } };
  const mb = git("merge-base", base, "HEAD").trim();
  const { since } = baseConfig(root, git("rev-parse", "--verify", `${base}^{commit}`).trim());
  const files = linesAddedSince(git, mb);
  if (!since || is(since, mb) || !is(since, "HEAD")) return files;
  const sinceThen = linesAddedSince(git, since);
  for (const [p, set] of files) {
    const keep = sinceThen.get(p);
    if (!keep) files.delete(p);
    else for (const n of [...set]) if (!keep.has(n)) set.delete(n);
  }
  return files;
}

export function ratchetCompare(rule, files) {
  let was = 0;
  let now = 0;
  const rows = [];
  for (const f of files) {
    if (!rule.globs.some((g) => g.test(f.path))) continue;
    const b = f.base === null || !rule.globs.some((g) => g.test(f.old ?? f.path)) ? 0 : rule.count(f.base, f.path).length;
    const lines = f.head === null ? [] : rule.count(f.head, f.path);
    was += b;
    now += lines.length;
    if (lines.length !== b) rows.push({ path: f.path, d: lines.length - b, lines });
  }
  if (now <= was) {
    const inGlob = files.filter((f) => rule.globs.some((g) => g.test(f.path)));
    const added = rule.fresh ? rule.fresh(inGlob) : [];
    if (!added.length) return [];
    return [{ rule, path: added[0].path, line: added[0].line, text: `a new or changed one at ${added.map((a) => `${a.path}:${a.line}`).join(", ")}, though the count held at ${was} -> ${now}` }];
  }
  rows.sort((x, y) => y.d - x.d);
  const top = rows[0];
  const each = rows.map((r) => `${r.path} ${r.d > 0 ? "+" : ""}${r.d}`).join(", ");
  return [{ rule, path: top.path, line: top.lines[0] ?? 0, text: `${was} -> ${now} across the files this change touched (${each})` }];
}

export function sizeCompare(rule, files, generated = () => false) {
  const hits = [];
  for (const f of files) {
    if (f.head === null || generated(f.path) || !rule.globs.some((g) => g.test(f.path))) continue;
    const was = f.base !== null && rule.globs.some((g) => g.test(f.old ?? f.path)) ? f.base : null;
    if (f.head <= rule.max_bytes || (was !== null && f.head <= was)) continue;
    if (was !== null && f.pathsOnly) continue;
    hits.push({ rule, path: f.path, line: 0, text: was !== null ? `${was} -> ${f.head} bytes` : f.added ? `${f.head} bytes, a new file` : `${f.head} bytes` });
  }
  return hits;
}

function touchedRows(root, base) {
  const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf-8", maxBuffer: 256 << 20 });
  const is = (a, b) => { try { git("merge-base", "--is-ancestor", a, b); return true; } catch { return false; } };
  const mb = git("merge-base", base, "HEAD").trim();
  const cfg = baseConfig(root, git("rev-parse", "--verify", `${base}^{commit}`).trim());
  const from = cfg.since && !is(cfg.since, mb) && is(cfg.since, "HEAD") ? cfg.since : mb;
  const parts = git("diff", "--name-status", "-z", ...MOVES, "--no-ext-diff", from, "HEAD", "--").split("\0");
  const rows = [];
  for (let i = 0; i < parts.length - 1; ) {
    const st = parts[i++];
    const old = parts[i++];
    rows.push({ st, old, cur: /^[RC]/.test(st) ? parts[i++] : old });
  }
  return { cfg, from, rows };
}

export function changedSizes(root, base, excluded = () => false) {
  const { cfg, from, rows } = touchedRows(root, base);
  const size = (rev, p) => {
    try { return Number(execFileSync("git", ["-C", root, "cat-file", "-s", `${rev}:${p}`], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim()); } catch { return null; }
  };
  const out = [];
  for (const { st, old, cur } of rows) {
    if (st[0] === "D" || excluded(cur) || excluded(old)) continue;
    const added = st[0] === "A" || st[0] === "C";
    const row = { path: cur, old, added, base: added ? null : size(from, old), head: size("HEAD", cur) };
    if (!added && row.base !== null && row.head !== null && row.head > row.base) {
      try {
        const diff = execFileSync("git", ["-C", root, "diff", "-U0", "--no-color", `${from}:${old}`, `HEAD:${cur}`], { encoding: "utf-8", maxBuffer: 256 << 20, stdio: ["ignore", "pipe", "ignore"] });
        row.pathsOnly = onlyImportPaths(diff);
      } catch { row.pathsOnly = false; }
    }
    out.push(row);
  }
  return { sizes: out, generated: cfg.generated ?? [] };
}

const IMPORT_LINE = /^\s*(?:(?:import|export)\b[^"'`]*?\bfrom\s*|import\s*|\}\s*from\s*)(["'])([^"'\n]+)\1\s*;?\s*$/;

export function onlyImportPaths(diff) {
  const minus = [], plus = [];
  let inHunk = false;
  for (const l of diff.split("\n")) {
    if (l.startsWith("@@")) { inHunk = true; continue; }
    if (!inHunk) continue;
    if (l.startsWith("-")) minus.push(l.slice(1));
    else if (l.startsWith("+")) plus.push(l.slice(1));
  }
  if (!plus.length || minus.length !== plus.length) return false;
  const shape = (l) => { const m = IMPORT_LINE.exec(l); return m ? l.replace(m[1] + m[2] + m[1], "\"\"") : null; };
  return minus.every((m, i) => { const a = shape(m), b = shape(plus[i]); return a !== null && a === b; });
}

export function changedPairs(root, base, excluded = () => false) {
  const { cfg, from, rows } = touchedRows(root, base);
  const show = (rev, p) => {
    let src;
    try { src = execFileSync("git", ["-C", root, "show", `${rev}:${p}`], { encoding: "utf-8", maxBuffer: 256 << 20, stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; }
    return src.length > 2_000_000 || src.includes("\0") ? null : src;
  };
  const copied = new Set();
  for (const r of rows) if (r.st[0] === "C" && !excluded(r.cur) && !copied.has(r.old)) { copied.add(r.old); r.takes = true; }
  const out = [];
  for (const { st, old, cur, takes } of rows) {
    if (excluded(cur) || excluded(old)) continue;
    const fresh = st[0] === "A" || (st[0] === "C" ? !takes : copied.has(old));
    const baseSide = fresh ? null : show(from, old);
    const headSide = st[0] === "D" ? null : show("HEAD", cur);
    if ((!fresh && baseSide === null) || (st[0] !== "D" && headSide === null)) continue;
    out.push({ path: cur, old, base: baseSide, head: headSide });
  }
  return { pairs: out, on: cfg.on ?? [] };
}

export const escData = (v) => String(v).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
export const escProp = (v) => escData(v).replace(/:/g, "%3A").replace(/,/g, "%2C");

export function lintFile(rules, path, src, added) {
  const lines = src.split("\n");
  const excused = (from, to) => {
    for (let i = Math.max(1, from - 1); i <= to; i++) if (OK.test(lines[i - 1] ?? "")) return true;
    return false;
  };
  const hits = [];
  for (const r of rules) {
    if (r.kind === "pr-text" || !r.globs.some((g) => g.test(path))) continue;
    if (r.unless && r.unless.test(src)) continue;
    if (r.kind === "line") {
      lines.forEach((text, i) => {
        const n = i + 1;
        if ((!added || added.has(n)) && r.re.test(text) && !excused(n, n)) hits.push({ rule: r, path, line: n });
      });
    } else if (r.kind === "module") {
      for (const { line, end } of r.check(src, path)) {
        if (added && ![...added].some((n) => n >= line && n <= end)) continue;
        if (!excused(line, end)) hits.push({ rule: r, path, line });
      }
    }
  }
  return hits;
}

export function lintPrText(rules, texts) {
  const hits = [];
  for (const r of rules.filter((x) => x.kind === "pr-text"))
    for (const [where, text] of texts) for (const m of String(text ?? "").matchAll(r.re)) hits.push({ rule: r, path: where, line: 0, text: m[0] });
  return hits;
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const root = arg("--root") ?? process.cwd();
  const base = arg("--base");
  const { rules, excluded: shared } = await loadRules(arg("--rules"));
  let excluded = shared;
  let hits;
  if (argv.includes("--pr-text")) {
    hits = lintPrText(rules, [["pull request title", process.env.PR_TITLE], ["pull request body", process.env.PR_BODY]]);
  } else if (base || argv.includes("--all")) {
    if (base) {
      const dirty = execFileSync("git", ["-C", root, "status", "--porcelain", "--untracked-files=no"], { encoding: "utf-8" }).split("\n").filter(Boolean);
      if (dirty.length) {
        console.error(`guardrail lint: ${dirty.length} tracked file(s) have changes not committed (${dirty.slice(0, 3).map((l) => l.slice(3)).join(", ")}). --base reads only committed lines, so commit them first, then run it again. (Not git stash: a stash is shared by every worktree of the repo.)`);
        return 2;
      }
    }
    let files;
    try {
      const at = base ? execFileSync("git", ["-C", root, "rev-parse", "--verify", `${base}^{commit}`], { encoding: "utf-8" }).trim() : "HEAD";
      const own = (baseConfig(root, at).exclude ?? []).map(globToRegExp);
      if (own.length) excluded = (p) => shared(p) || own.some((e) => e.test(p));
      files = base ? addedLines(root, base) : new Map(tracked(root).map((p) => [p, null]));
    } catch (e) {
      if (/guardrail-lint\.json/.test(e.message)) { console.error(`guardrail lint: ${e.message}`); return 2; }
      console.error(`guardrail lint: git failed (${String(e.message).split("\n")[0]}). It needs the history back to the merge base.`);
      return 2;
    }
    hits = [];
    for (const [p, added] of files) {
      if (excluded(p)) continue;
      let src;
      try {
        const st = lstatSync(join(root, p));
        if (!st.isFile() || st.size > 2_000_000) continue;
        src = readFileSync(join(root, p), "utf-8");
      } catch { continue; }
      if (src.includes("\0")) continue;
      hits.push(...lintFile(rules, p, src, added));
    }
    const ratchets = rules.filter((r) => r.kind === "ratchet");
    if (base && ratchets.length) {
      let ch;
      try { ch = changedPairs(root, base, excluded); } catch (e) {
        console.error(`guardrail lint: ${/guardrail-lint\.json/.test(e.message) ? e.message : `git failed (${String(e.message).split("\n")[0]})`}`);
        return 2;
      }
      for (const r of ratchets) if (!r.opt_in || ch.on.includes(r.id)) hits.push(...ratchetCompare(r, ch.pairs));
    }
    const sizes = rules.filter((r) => r.kind === "size");
    if (sizes.length) {
      let ch;
      try {
        ch = base
          ? changedSizes(root, base, excluded)
          : {
              sizes: [...files.keys()].filter((p) => !excluded(p)).map((p) => {
                const st = lstatSync(join(root, p), { throwIfNoEntry: false });
                return { path: p, base: null, head: st?.isFile() ? st.size : null };
              }),
              generated: baseConfig(root, "HEAD").generated ?? [],
            };
      } catch (e) {
        console.error(`guardrail lint: ${/guardrail-lint\.json/.test(e.message) ? e.message : `git failed (${String(e.message).split("\n")[0]})`}`);
        return 2;
      }
      const gen = ch.generated.map(globToRegExp);
      for (const r of sizes) hits.push(...sizeCompare(r, ch.sizes, (p) => gen.some((g) => g.test(p))));
    }
  } else {
    console.error("usage: mo-gates.mjs --base <ref> | --all | --pr-text  [--root dir] [--json]");
    return 2;
  }
  if (argv.includes("--json")) console.log(JSON.stringify(hits.map((h) => ({ rule: h.rule.id, path: h.path, line: h.line, text: h.text }))));
  else for (const h of hits) {
    const at = h.line ? `${h.path}:${h.line}` : h.path;
    const msg = `${at}: ${h.text ? `"${h.text}": ` : ""}${h.rule.message} (${h.rule.id})`;
    console.log(process.env.GITHUB_ACTIONS ? `::error${h.line ? ` file=${escProp(h.path)},line=${h.line}` : ""}::${escData(msg)}` : msg);
  }
  if (!argv.includes("--json")) console.log(`guardrail lint: ${hits.length ? `${hits.length} hit(s)` : "ok"}${base ? ` (lines added since ${base})` : ""}`);
  return hits.length ? 1 : 0;
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(fileURLToPath(import.meta.url)) === real(process.argv[1])) process.exitCode = await main(process.argv.slice(2));
