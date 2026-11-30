import { spawnSync } from "node:child_process";
import { extname } from "node:path";
import { tmpdir } from "node:os";

const CSS_KEEP = [/^\/\*!/, /@license\b|@preserve\b|\bcopyright\b|SPDX-License-Identifier/i, /^\/\*\s*(stylelint-|prettier-ignore|biome-ignore|csslint\b|purgecss\b|rtl:|autoprefixer:|webpackIgnore)/];
const cssKeeps = (c, extra = []) => CSS_KEEP.some((re) => re.test(c)) || extra.some((re) => re.test(c));

function cssScan(text) {
  const parts = [];
  let i = 0;
  let code = "";
  const flush = () => { if (code) parts.push({ kind: "code", text: code }); code = ""; };
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== ch && text[j] !== "\n") j += text[j] === "\\" ? 2 : 1;
      flush();
      parts.push({ kind: "string", text: text.slice(i, j + 1) });
      i = j + 1;
    } else if (ch === "/" && text[i + 1] === "*") {
      const e = text.indexOf("*/", i + 2);
      const j = e < 0 ? text.length : e + 2;
      flush();
      parts.push({ kind: "comment", text: text.slice(i, j) });
      i = j;
    } else if (/url\(/iy.test(text.slice(i, i + 4)) && !/["']/.test(text.slice(i + 4).trimStart()[0] ?? "")) {
      const e = text.indexOf(")", i);
      const j = e < 0 ? text.length : e + 1;
      flush();
      parts.push({ kind: "string", text: text.slice(i, j) });
      i = j;
    } else {
      code += ch;
      i++;
    }
  }
  flush();
  return parts;
}

const isSpace = (c) => c === " " || c === "\t";

function removeRange(text, s, e) {
  let ls = s;
  while (ls > 0 && isSpace(text[ls - 1])) ls--;
  let le = e;
  while (le < text.length && isSpace(text[le])) le++;
  const lineStart = ls === 0 || text[ls - 1] === "\n";
  const lineEnd = le >= text.length || text[le] === "\n";
  if (lineStart && lineEnd) return [ls, le < text.length ? le + 1 : le, ""];
  if (lineEnd) return [ls, le, ""];
  if (lineStart) return [s, le, ""];
  const l = isSpace(text[s - 1]);
  const r = isSpace(text[e]);
  if (l && r) return [s, le, ""];
  const word = (c) => /[A-Za-z0-9_%-]/.test(c ?? "");
  return [s, e, !l && !r && word(text[s - 1]) && word(text[e]) ? " " : ""];
}

export function stripCss(text, keep = []) {
  let out = "";
  let at = 0;
  let pos = 0;
  for (const p of cssScan(text)) {
    const s = pos;
    pos += p.text.length;
    if (p.kind !== "comment" || cssKeeps(p.text, keep)) continue;
    const [a, b, rep] = removeRange(text, s, pos);
    if (a < at) continue;
    out += text.slice(at, a) + rep;
    at = b;
  }
  return out + text.slice(at);
}

function cssShape(text, keep) {
  const out = [];
  for (const p of cssScan(text)) {
    if (p.kind === "comment") { if (cssKeeps(p.text, keep)) out.push(["kept", p.text]); continue; }
    if (p.kind === "string") { out.push(["string", p.text]); continue; }
    out.push(["code", p.text]);
  }
  const merged = [];
  for (const [k, t] of out) {
    const last = merged[merged.length - 1];
    if (k === "code" && last && last[0] === "code") last[1] += t;
    else merged.push([k, t]);
  }
  return JSON.stringify(merged.map(([k, t]) => (k === "code" ? [k, t.replace(/\s+/g, " ").trim()] : [k, t])).filter(([k, t]) => k !== "code" || t));
}

export function cssKept(text, keep = []) {
  return cssScan(text).filter((p) => p.kind === "comment" && cssKeeps(p.text, keep)).reduce((n, p) => n + p.text.split("\n").length, 0);
}

export function proveCss(before, after, keep = []) {
  return cssShape(before, keep) === cssShape(after, keep);
}

const HEREDOC = /<<(-?)\s*(\\|'|")?([A-Za-z_][A-Za-z0-9_]*)['"]?/g;
const SHELL_KEEP = [/^#!/, /^#\s*shellcheck\s/, /copyright|SPDX-License-Identifier/i];

function shellLines(text, keep = []) {
  const lines = text.split(/(?<=\n)/);
  const kinds = [];
  let pending = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (pending.length) {
      const t = pending[0];
      const body = line.replace(/\n$/, "");
      kinds.push("heredoc");
      if ((t.strip ? body.replace(/^\t+/, "") : body) === t.word) pending.shift();
      continue;
    }
    const trimmed = line.trimStart();
    if (trimmed.startsWith("#") && !(i === 0 && trimmed.startsWith("#!"))) {
      kinds.push(SHELL_KEEP.some((re) => re.test(trimmed)) || keep.some((re) => re.test(trimmed)) ? "kept" : "comment");
      continue;
    }
    kinds.push(i === 0 && trimmed.startsWith("#!") ? "kept" : "code");
    for (const m of line.matchAll(HEREDOC)) pending.push({ strip: m[1] === "-", word: m[3] });
  }
  return { lines, kinds };
}

export function stripShell(text, keep = []) {
  const { lines, kinds } = shellLines(text, keep);
  return lines.filter((_, i) => kinds[i] !== "comment").join("");
}

function bashReprint(text) {
  const body = text.replace(/^#!.*\n/, "");
  const env = { PATH: "/usr/bin:/bin" };
  const opts = { encoding: "utf-8", env, cwd: tmpdir(), input: body };
  if (spawnSync("bash", ["--noprofile", "--norc", "-n"], opts).status !== 0) return null;
  const r = spawnSync("bash", ["--noprofile", "--norc", "-c", 'eval "__strip_proof() {\n$1\n}" && [ "$(declare -F)" = "declare -f __strip_proof" ] && declare -f __strip_proof', "x", body], { ...opts, input: undefined });
  return r.status === 0 ? r.stdout : null;
}

const LINENO_RE = /\bLINENO\b/;
const TRAP_LINE = /^\s*trap\s+(?:'([^']*)'|"([^"]*)")\s+(?:ERR|EXIT)(?:\s+(?:ERR|EXIT))*\s*$/;

function trapMessageOnly(line) {
  const m = TRAP_LINE.exec(line);
  if (!m) return false;
  const cmd = (m[1] ?? m[2]).replace(/\s[12]?>&[12]\b/g, " ");
  if (/`|\$\(|\||&|[<>]/.test(cmd)) return false;
  const parts = cmd.split(";").map((x) => x.trim());
  let uses = 0;
  for (const p of parts) {
    if (!LINENO_RE.test(p)) continue;
    if (!/^(echo|printf)\s/.test(p) || /^printf\s+(--\s+)?-v\b/.test(p)) return false;
    uses++;
  }
  return uses > 0;
}

export function linenoTrapOnly(text) {
  const { lines, kinds } = shellLines(text);
  let uses = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!LINENO_RE.test(lines[i]) || kinds[i] === "comment") continue;
    if (kinds[i] !== "code" || !trapMessageOnly(lines[i].replace(/\n$/, ""))) return false;
    uses++;
  }
  return uses > 0;
}

export function proveShell(before, after, keep = []) {
  for (const t of [before, after]) if (LINENO_RE.test(t) && !linenoTrapOnly(t)) return false;
  const a = bashReprint(before);
  const b = bashReprint(after);
  if (a === null || b === null || a !== b) return false;
  const kept = (t) => { const { lines, kinds } = shellLines(t, keep); return JSON.stringify(lines.filter((_, i) => kinds[i] === "kept" || kinds[i] === "heredoc")); };
  return kept(before) === kept(after);
}

export function shellKept(text, keep = []) {
  const { kinds } = shellLines(text, keep);
  return kinds.filter((k, i) => k === "kept" && i > 0).length;
}

export function isShellFile(path, text) {
  const e = extname(path);
  if (e === ".sh" || e === ".bash") return true;
  if (e) return false;
  return /^#!\s*\S*\/(env\s+)?(ba)?sh\b/.test(text);
}

export const isCssFile = (path) => extname(path) === ".css";
