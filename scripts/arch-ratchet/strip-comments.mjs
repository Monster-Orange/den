#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stripCss, proveCss, stripShell, proveShell, cssKept, shellKept, isShellFile, isCssFile, linenoTrapOnly } from "./strip-other.mjs";

export const EXTS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", "vendor", ".next", "out"]);
const JS_EXTS = new Set([".js", ".jsx", ".mjs", ".cjs"]);

export const KEEP = [
  /^\/\* empty \*\/$/,
  /^\/\*!/,
  /@license\b|@preserve\b|SPDX-License-Identifier|\bcopyright\b/i,
  /^\/\/\/\s*<(reference|amd-)/,
  /^\/[/*]\s*@ts-(expect-error|ignore|nocheck|check)\b/,
  /^\/[/*]\s*(eslint|eslint-disable|eslint-enable|eslint-disable-line|eslint-disable-next-line|global|globals|exported)\b/,
  /^\/[/*]\s*(jshint|jslint|tslint:|prettier-ignore|biome-ignore|deno-lint-ignore|deno-fmt-ignore|oxlint-disable|stylelint-)/,
  /^\/[/*]\s*(istanbul|c8|v8|node:coverage)\s+(ignore|disable|enable)/,
  /@(vitest|jest)-environment\b/,
  /@jsx(ImportSource|Runtime|Frag)?\b/,
  /[@#]__(PURE|NO_SIDE_EFFECTS|INLINE|NOINLINE)__/,
  /\bwebpack[A-Z][A-Za-z]*\s*:|@vite-ignore|\bvite-ignore\b/,
  /^\/\/[#@]\s*source(Mapping)?URL=/,
  /^\/\/\s*@flow\b|^\/\*\s*@flow\b/,
  /^\/\/\s*effect:\s*\S/,
];
const JSDOC_TYPES = /@(type|typedef|param|returns?|template|satisfies|import|callback|enum|extends|augments|implements|this|overload|property|prop)\b/;

export function loadTypeScript(cwd) {
  const tries = [process.env.STRIP_TS, join(cwd, "package.json"), import.meta.url].filter(Boolean);
  for (const t of tries) {
    try {
      const req = createRequire(t.startsWith("file:") ? t : resolve(t));
      const p = req.resolve("typescript");
      const ts = req("typescript");
      ts.__path = t.startsWith("file:") ? p : resolve(t);
      return ts;
    } catch {}
  }
  throw new Error("strip-comments: typescript not found. Run it from a repo with typescript installed, or set STRIP_TS to a package.json whose folder has it.");
}

function scriptKind(ts, file) {
  const e = extname(file);
  if (e === ".tsx") return ts.ScriptKind.TSX;
  if (e === ".jsx") return ts.ScriptKind.JSX;
  if (JS_EXTS.has(e)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function leaves(ts, sf) {
  const out = [];
  const isDoc = (n) => n.kind >= ts.SyntaxKind.FirstJSDocNode && n.kind <= ts.SyntaxKind.LastJSDocNode;
  const walk = (n) => {
    if (isDoc(n)) return;
    const kids = n.getChildren(sf);
    if (kids.length === 0) { if (n.kind !== ts.SyntaxKind.SyntaxList) out.push(n); }
    else for (const k of kids) walk(k);
  };
  walk(sf);
  return out;
}

function commentRanges(ts, file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(ts, file));
  const toks = leaves(ts, sf);
  const seen = new Map();
  const add = (r, before, after) => {
    if (!seen.has(r.pos)) seen.set(r.pos, { pos: r.pos, end: r.end, before, after });
  };
  const JsxText = ts.SyntaxKind.JsxText;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const prev = toks[i - 1];
    const next = toks[i + 1];
    if (t.kind === JsxText) continue;
    if (!prev || prev.kind !== JsxText)
      for (const r of ts.getLeadingCommentRanges(text, t.pos) ?? []) add(r, prev, t);
    if (next && next.kind !== JsxText)
      for (const r of ts.getTrailingCommentRanges(text, t.end) ?? []) add(r, t, next);
  }
  return [...seen.values()].sort((a, b) => a.pos - b.pos);
}

const REPO_KEEP = [];
const REPO_SHELL = new Set();
const REPO_EXCLUDE = [];
let REPO_TOP = process.cwd();

export function loadRepoKeeps(cwd, atRev = null) {
  REPO_KEEP.length = 0;
  REPO_SHELL.clear();
  REPO_EXCLUDE.length = 0;
  let top = cwd;
  try { top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch {}
  REPO_TOP = top;
  let text = null;
  if (atRev) {
    try { text = execFileSync("git", ["show", `${atRev}:.strip-comments.json`], { cwd: top, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }); } catch { text = null; }
  } else {
    const f = join(top, ".strip-comments.json");
    if (existsSync(f)) text = readFileSync(f, "utf-8");
  }
  if (text === null) return REPO_KEEP;
  const j = JSON.parse(text);
  for (const key of ["keep", "shell", "exclude"]) {
    if (j[key] !== undefined && !Array.isArray(j[key])) throw new Error(`strip-comments: .strip-comments.json's "${key}" must be a list, like ["e2e/fixtures"]`);
  }
  for (const k of j.keep ?? []) REPO_KEEP.push(new RegExp(k));
  for (const p of j.shell ?? []) REPO_SHELL.add(p.replace(/^\.\//, ""));
  for (const p of j.exclude ?? []) REPO_EXCLUDE.push(p.replace(/^\.\//, "").replace(/\/+$/, ""));
  return REPO_KEEP;
}

function keeps(ts, file, c, extra) {
  if (KEEP.some((re) => re.test(c))) return true;
  if (REPO_KEEP.some((re) => re.test(c))) return true;
  if (extra.some((re) => re.test(c))) return true;
  if (JS_EXTS.has(extname(file)) && c.startsWith("/**") && JSDOC_TYPES.test(c)) return true;
  return false;
}

function emptyBlock(ts, r) {
  const b = r.before;
  const a = r.after;
  if (!b || !a) return false;
  if (b.kind !== ts.SyntaxKind.OpenBraceToken || a.kind !== ts.SyntaxKind.CloseBraceToken) return false;
  const p = b.parent?.kind === ts.SyntaxKind.SyntaxList ? b.parent.parent : b.parent;
  return !!p && (p.kind === ts.SyntaxKind.Block || p.kind === ts.SyntaxKind.CaseBlock || p.kind === ts.SyntaxKind.ModuleBlock);
}

function jsxEmpty(ts, r) {
  const b = r.before;
  const a = r.after;
  if (!b || !a || b.kind !== ts.SyntaxKind.OpenBraceToken || a.kind !== ts.SyntaxKind.CloseBraceToken) return false;
  const p = b.parent;
  return !!p && p.kind === ts.SyntaxKind.JsxExpression && !p.expression && a.parent === p;
}

const isSpace = (ch) => ch === " " || ch === "\t";

export function stripComments(ts, file, text, opts = {}) {
  const extra = opts.keep ?? [];
  const all = commentRanges(ts, file, text);
  const cut = [];
  let kept = 0;
  const blocks = new Set();
  for (const r of all) {
    const c = text.slice(r.pos, r.end);
    if (keeps(ts, file, c, extra)) { kept++; continue; }
    if (jsxEmpty(ts, r)) {
      cut.push({ pos: ts.skipTrivia(text, r.before.pos), end: r.after.end, with: "", exact: true });
      continue;
    }
    if (emptyBlock(ts, r)) {
      const key = r.before.pos;
      if (!blocks.has(key)) { blocks.add(key); cut.push({ pos: r.pos, end: r.end, with: "/* empty */" }); continue; }
    }
    cut.push({ pos: r.pos, end: r.end, with: "" });
  }
  const parts = [];
  let at = 0;
  for (const r of cut) {
    if (r.pos < at) continue;
    let s = r.pos;
    let e = r.end;
    let rep = r.with;
    if (!rep && !r.exact) {
      let ls = s;
      while (ls > 0 && isSpace(text[ls - 1])) ls--;
      const lineStart = ls === 0 || text[ls - 1] === "\n";
      let le = e;
      while (le < text.length && isSpace(text[le])) le++;
      const lineEnd = le >= text.length || text[le] === "\n" || text[le] === "\r";
      if (lineStart && lineEnd) {
        s = ls;
        e = le;
        if (text[e] === "\r") e++;
        if (text[e] === "\n") e++;
        else if (s > 0 && text[s - 1] === "\n" && e >= text.length) s--;
      } else if (lineEnd) {
        s = ls;
        e = le;
      } else if (lineStart) {
        e = le;
      } else {
        const lsp = s > 0 && isSpace(text[s - 1]);
        const rsp = isSpace(text[e]);
        if (lsp && rsp) e = le;
        else if (!lsp && !rsp) rep = " ";
      }
    }
    if (s < at) s = at;
    parts.push(text.slice(at, s), rep);
    at = e;
  }
  parts.push(text.slice(at));
  return { text: parts.join(""), removed: cut.length, kept };
}

export function countComments(ts, file, text) {
  let removable = 0;
  let kept = 0;
  for (const r of commentRanges(ts, file, text)) {
    const c = text.slice(r.pos, r.end);
    const lines = c.split("\n").length;
    if (keeps(ts, file, c, [])) kept += lines;
    else removable += lines;
  }
  return { removable, kept };
}

function emit(ts, file, text) {
  return ts.transpileModule(text, {
    fileName: file,
    reportDiagnostics: false,
    compilerOptions: {
      removeComments: true,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
      verbatimModuleSyntax: false,
      isolatedModules: true,
      allowJs: true,
    },
  }).outputText;
}

function tokenList(ts, file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(ts, file));
  const out = [];
  for (const n of leaves(ts, sf)) {
    const p = n.parent;
    if ((n.kind === ts.SyntaxKind.OpenBraceToken || n.kind === ts.SyntaxKind.CloseBraceToken) && p && p.kind === ts.SyntaxKind.JsxExpression && !p.expression) continue;
    const t = n.getText(sf);
    const last = out[out.length - 1];
    if (n.kind === ts.SyntaxKind.JsxText && last && last[0] === n.kind) { last[1] += t; continue; }
    out.push([n.kind, t]);
  }
  for (const r of commentRanges(ts, file, text)) {
    const c = text.slice(r.pos, r.end);
    if (c !== "/* empty */" && keeps(ts, file, c, [])) out.push(["kept", c]);
  }
  return JSON.stringify(out.map((x) => (x[0] === ts.SyntaxKind.JsxText ? [x[0], x[1].replace(/\s+/g, " ")] : x)));
}

export function proveSame(ts, file, before, after) {
  const a = emit(ts, file, before);
  const b = emit(ts, file, after);
  const same = a === b && tokenList(ts, file, before) === tokenList(ts, file, after);
  return { same, sha: createHash("sha256").update(a).digest("hex") };
}

const isTs = (p) => EXTS.includes(extname(p)) && !/\.d\.[mc]?ts$/.test(p);

function langOf(p, text, withs) {
  if (isTs(p)) return "ts";
  if (withs.has("css") && isCssFile(p)) return "css";
  if (withs.has("shell") && (REPO_SHELL.has(relative(REPO_TOP, resolve(REPO_TOP, p))) || isShellFile(p, text ?? headOf(p)))) return "shell";
  return null;
}

function headOf(p) {
  try { return readFileSync(p, "utf-8").slice(0, 200); } catch { return ""; }
}

function walkFiles(root, withs, out = []) {
  const st = statSync(root);
  if (st.isFile()) {
    if (langOf(root, null, withs)) out.push(root);
    return out;
  }
  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walkFiles(join(root, e.name), withs, out);
    } else if (e.isFile()) {
      const p = join(root, e.name);
      if (langOf(p, null, withs)) out.push(p);
    }
  }
  return out;
}

function countLines(text, stripped) {
  const a = text.split("\n").length;
  const b = stripped.split("\n").length;
  return a - b;
}

function parseArgs(argv) {
  const o = { mode: null, base: null, head: "HEAD", keep: [], paths: [], exclude: [], withs: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--write" || a === "--check" || a === "--count" || a === "--proof") o.mode = a.slice(2);
    else if (a === "--base") o.base = argv[++i];
    else if (a === "--head") o.head = argv[++i];
    else if (a === "--keep") o.keep.push(new RegExp(argv[++i]));
    else if (a === "--exclude") o.exclude.push(argv[++i]);
    else if (a === "--with") for (const w of argv[++i].split(",")) o.withs.add(w.trim());
    else if (a === "--help" || a === "-h") o.mode = "help";
    else o.paths.push(a);
  }
  return o;
}

const USAGE = `strip-comments: take comments out of TypeScript and JavaScript, by parser.
  --write <paths...>     strip in place (skips node_modules, dist, build, vendor and .d.ts/.d.mts/.d.cts)
  --check <paths...>     exit 1 when a file still has a comment that would go
  --count <paths...>     comment lines: removable and kept, for checkpoints
  --proof --base <rev>   every file changed in merge-base(<rev>, HEAD)..HEAD (committed
                         only) must give the same tokens, kept directives and tsc
                         removeComments output; any other changed file fails
  --head <rev>           prove merge-base(<base>, <rev>)..<rev> instead of ..HEAD, so
                         the strip commit proves on its own under later commits
  --keep <regex>         also keep comments matching it (repeatable)
                         a repo's own waivers go in .strip-comments.json at its root:
                         {"keep": ["raw-code-ok:"], "shell": ["scripts/lib"]}; --proof
                         checks those waivers; "shell" names sourced files with no shebang
  --exclude <prefix>     skip paths starting with it (repeatable); a repo's own list goes in
                         .strip-comments.json: {"exclude": ["e2e/fixtures"]} (whole folder names)
  --with css,shell       also strip/count CSS (/* */) and shell (whole # lines; never
                         #!, shellcheck or heredocs). --proof always checks both:
                         CSS by token shape, shell by bash's own reprint of the code
Kept: /*! and license headers, /// references, @ts- directives, lint and formatter
pragmas, coverage ignores, bundler magic comments, JSDoc types in JavaScript.
An empty block keeps /* empty */ so no-empty stays green.`;

function git(args) {
  return execFileSync("git", args, { encoding: "utf-8", maxBuffer: 1 << 30 });
}

export function main(argv) {
  const o = parseArgs(argv);
  if (!o.mode || o.mode === "help") { console.log(USAGE); return o.mode ? 0 : 2; }
  const ts = loadTypeScript(process.cwd());
  loadRepoKeeps(process.cwd());
  const inRepoExclude = (p) => {
    const rel = relative(REPO_TOP, p);
    return REPO_EXCLUDE.some((x) => rel === x || rel.startsWith(`${x}/`));
  };
  const excluded = (p) => o.exclude.some((x) => relative(process.cwd(), p).startsWith(x)) || inRepoExclude(p);
  if (o.mode === "proof") {
    if (!o.base) { console.error("--proof needs --base <rev>"); return 2; }
    const head = git(["rev-parse", o.head]).trim();
    const mb = git(["merge-base", o.base, head]).trim();
    loadRepoKeeps(process.cwd(), mb);
    const changed = git(["diff", "--name-status", "--no-renames", mb, head, "--"]).trim().split("\n").filter(Boolean);
    let ok = 0;
    let bad = 0;
    let lineno = 0;
    const h = createHash("sha256");
    for (const line of changed) {
      const [st, path] = line.split("\t");
      if (path === ".strip-comments.json" && st !== "D") { console.log("config: .strip-comments.json changed on this branch; the proof used the base's copy, so land it first in its own PR"); continue; }
      const before = st === "M" ? git(["show", `${mb}:${path}`]) : "";
      const lang = st === "M" ? langOf(path, before, new Set(["css", "shell"])) : null;
      if (!lang) { console.log(`NOT PROVEN ${path} (${st === "M" ? "not a TS/JS, CSS or shell source" : `status ${st}`})`); bad++; continue; }
      const after = git(["show", `${head}:${path}`]);
      const same = lang === "ts" ? proveSame(ts, path, before, after).same : lang === "css" ? proveCss(before, after, REPO_KEEP) : proveShell(before, after, REPO_KEEP);
      if (same && lang === "shell" && linenoTrapOnly(before)) lineno++;
      if (same) { ok++; h.update(`${path}\0${lang}\0${createHash("sha256").update(after).digest("hex")}\n`); } else { console.log(`DIFFERS ${path}`); bad++; }
    }
    if (bad === 0) console.log(`proof at ${head.slice(0, 12)}: ${ok} files changed, tokens and tsc removeComments output identical before and after (typescript ${ts.version}; CSS by token shape, shell by bash's reprint${lineno ? `; ${lineno} with $LINENO in ERR/EXIT trap messages only, whose line numbers shift` : ""}, sha256 ${h.digest("hex").slice(0, 16)})`);
    else console.log(`proof FAILED: ${bad} of ${changed.length} files not proven`);
    return bad === 0 ? 0 : 1;
  }
  const files = (o.paths.length ? o.paths : ["."]).flatMap((p) => walkFiles(resolve(p), o.withs)).filter((p) => !excluded(p));
  let removable = 0;
  let kept = 0;
  let changedFiles = 0;
  let unproven = 0;
  for (const f of files) {
    const text = readFileSync(f, "utf-8");
    const lang = langOf(f, text, o.withs);
    if (lang !== "ts") {
      const keep = [...REPO_KEEP, ...o.keep];
      const out = lang === "css" ? stripCss(text, keep) : stripShell(text, keep);
      if (o.mode === "count") { removable += countLines(text, out); kept += lang === "css" ? cssKept(text, keep) : shellKept(text, keep); continue; }
      if (out === text) continue;
      changedFiles++;
      if (o.mode === "check") { console.log(`has comments: ${relative(process.cwd(), f)}`); continue; }
      if (!(lang === "css" ? proveCss(text, out, keep) : proveShell(text, out, keep))) { console.log(`left alone, strip would change code: ${relative(process.cwd(), f)}`); unproven++; continue; }
      writeFileSync(f, out);
      continue;
    }
    if (o.mode === "count") {
      const c = countComments(ts, f, text);
      removable += c.removable;
      kept += c.kept;
      continue;
    }
    const r = stripComments(ts, f, text, { keep: o.keep });
    if (r.text === text) continue;
    changedFiles++;
    if (o.mode === "check") { console.log(`has comments: ${relative(process.cwd(), f)}`); continue; }
    if (!proveSame(ts, f, text, r.text).same) { console.log(`left alone, strip would change code: ${relative(process.cwd(), f)}`); unproven++; continue; }
    writeFileSync(f, r.text);
  }
  if (o.mode === "count") { console.log(`comment lines: ${removable} removable, ${kept} kept, in ${files.length} files`); return 0; }
  if (o.mode === "check") return changedFiles ? 1 : 0;
  console.log(`stripped ${changedFiles - unproven} of ${files.length} files${unproven ? `; ${unproven} left alone (see above)` : ""}`);
  return 0;
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(fileURLToPath(import.meta.url)) === real(process.argv[1])) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { if (!String(e?.message).startsWith("strip-comments: ")) throw e; console.error(e.message); process.exitCode = 2; }
}
