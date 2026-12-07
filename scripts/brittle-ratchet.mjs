#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

export const KINDS = [
  "sleeps",
  "positional",
  "classSelectors",
  "englishAsserts",
];
const DEFAULT_FILES = [
  "tests/**/*.browser.*",
  "tests/**/*.test.*",
  "gate/*.mjs",
];
export const ALLOW_FILE = ".brittle-allow.json";
export const WHY = ["legal", "pricing", "security", "consent"];
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "coverage"]);

const ADVICE = {
  sleeps:
    "wait for a state instead: waitFor(page, { dialog | row }) or " +
    "settled(page, url, action) (tests/unit/helpers/find.ts), " +
    "await expect(locator).toBeVisible(), expect.poll(…) or " +
    "page.waitForFunction(…)",
  positional:
    "pick by what the row is, not where it sits: byRole(page, role, name), " +
    "byLabel(page, label) (tests/unit/helpers/find.ts), a data-* " +
    "attribute, or locator.filter({ hasText })",
  classSelectors:
    "use a role or label finder (byRole, byLabel in " +
    "tests/unit/helpers/find.ts) or a data-* attribute or id the page " +
    "keeps for tests, not a styling class",
  englishAsserts:
    "assert on state (a data-* value, a count, an aria-* attribute) or the " +
    "i18n key's text, not a literal English sentence",
};

export function codeOnly(src) {
  const out = src.split("");
  const blank = (a, b, ch = " ") => {
    for (let i = a; i < b; i++) if (out[i] !== "\n") out[i] = ch;
  };
  let i = 0;
  const n = src.length;
  const tmplDepth = [];
  let braces = 0;
  let lastSig = "";
  const readString = (q, from) => {
    let j = from + 1;
    while (j < n && src[j] !== q && src[j] !== "\n") {
      if (src[j] === "\\") j++;
      j++;
    }
    return j;
  };
  const readTemplate = (from) => {
    let j = from;
    while (j < n) {
      if (src[j] === "\\") j += 2;
      else if (src[j] === "`") return [j, false];
      else if (src[j] === "$" && src[j + 1] === "{") return [j, true];
      else j++;
    }
    return [n, false];
  };
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      const e = src.indexOf("\n", i);
      const end = e < 0 ? n : e;
      blank(i, end, "\u0001");
      i = end;
    } else if (c === "/" && d === "*") {
      const e = src.indexOf("*/", i + 2);
      const end = e < 0 ? n : e + 2;
      blank(i, end, "\u0001");
      i = end;
    } else if (c === '"' || c === "'") {
      const e = readString(c, i);
      blank(i + 1, e);
      i = e + 1;
      lastSig = c;
    } else if (c === "`") {
      const [e, opened] = readTemplate(i + 1);
      blank(i + 1, e);
      if (opened) {
        tmplDepth.push(braces);
        i = e + 2;
        lastSig = "{";
      } else {
        i = e + 1;
        lastSig = "`";
      }
    } else if (
      c === "/" &&
      (lastSig === "" || /[(,=:[!&|?{};+\-*%<>~^]/.test(lastSig))
    ) {
      let j = i + 1;
      let cls = false;
      while (j < n && src[j] !== "\n") {
        if (src[j] === "\\") j++;
        else if (src[j] === "[") cls = true;
        else if (src[j] === "]") cls = false;
        else if (src[j] === "/" && !cls) break;
        j++;
      }
      blank(i + 1, j);
      i = j + 1;
      lastSig = "/";
    } else if (c === "{") {
      braces++;
      lastSig = c;
      i++;
    } else if (c === "}") {
      if (tmplDepth.length && tmplDepth[tmplDepth.length - 1] === braces) {
        tmplDepth.pop();
        const [e, opened] = readTemplate(i + 1);
        blank(i + 1, e);
        if (opened) {
          tmplDepth.push(braces);
          i = e + 2;
          lastSig = "{";
        } else {
          i = e + 1;
          lastSig = "`";
        }
      } else {
        braces--;
        lastSig = c;
        i++;
      }
    } else {
      if (!/\s/.test(c)) {
        lastSig = /[\w$)\]]/.test(c) ? "a" : c;
      }
      i++;
    }
  }
  return out.join("");
}

function literalAt(src, at) {
  const q = src[at];
  if (q !== '"' && q !== "'" && q !== "`" && q !== "/") return null;
  let j = at + 1;
  while (j < src.length && src[j] !== q) {
    if (src[j] === "\\") j++;
    if (q !== "`" && src[j] === "\n") return null;
    j++;
  }
  return [src.slice(at + 1, j), q];
}

const lineOf = (starts, idx) => {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= idx) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
};

const num = (s) => Number(String(s).replace(/_/g, ""));

export function hasClassToken(sel) {
  const s = sel
    .replace(/\$\{[^}]*\}/g, "x")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/"[^"]*"|'[^']*'/g, "");
  return (
    /(?:^|[\s>+~,(*\w\])])\.[A-Za-z_-][\w-]*/.test(s) &&
    !/^\s*\.\/|^\.\.?$/.test(s)
  );
}

export function isEnglish(text, min = 2) {
  const t = text.trim();
  if (!t || /[/\\=<>{}[\]_$#@|`*^]/.test(t)) return false;
  if (/^[\w.-]+$/.test(t) && !/\s/.test(t) && min > 1) return false;
  const words = t
    .split(/\s+/)
    .filter((w) => /^[("']?[A-Za-z][a-z'’]*[A-Za-z]?[)"'.,:;!?…]*$/.test(w));
  const longWords = words.filter((w) => /[A-Za-z]{2,}/.test(w));
  return words.length >= min && longWords.length >= 1;
}

const SELECTOR_CALLS =
  /(?:\.|\b)(locator|\$\$?|\$\$?eval|waitForSelector|querySelector(?:All)?|closest|matches|click|dblclick|hover|fill|check|textContent|innerText|isVisible)\s*\([\s\u0001]*/g;
const ASSERT_CALLS =
  /\.(toBe|toEqual|toStrictEqual|toContain|toMatch|toHaveText|toContainText)\s*\([\s\u0001]*/g;
const LIST_INDEX =
  /(?<![\w$.])(?:rows|lines|cells|items|cols|columns|parts|boxes|els|elements|nodes|buttons|btns|links|tabs|cards|options|texts|labels|words|fields|out|output|stdout)\s*\[\s*\d+\s*\]/g;
const TEXT_FINDERS = /\b(getByText)\s*\([\s\u0001]*/g;
const TEXT_CALLS =
  /\.(includes|startsWith|endsWith|indexOf|search|match)\s*\([\s\u0001]*/g;
const COMPARES = /[!=]==?[\s\u0001]*/g;
const REGEX_TESTS = /\/[dgimsuy]*\s*\.\s*(?:test|exec)\s*\(/g;

export function proseWords(text) {
  return text
    .split(/\s+/)
    .filter((w) => /^[("'‘“]?[A-Za-z][a-z'’]+[)"'’”.,:;!?…]*$/.test(w)).length;
}

function literalText(lit) {
  let t = lit[0];
  if (lit[1] === "/")
    t = t
      .replace(/\\[bBsSdDwW][+*?]?|\.[*+?]|[\^$()|?+*]/g, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/\\(.)/g, "$1");
  if (lit[1] === "`") t = t.replace(/\$\{[^}]*\}/g, " ");
  return t;
}

export function scan(src, lits = null) {
  const code = codeOnly(src);
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") starts.push(i + 1);
  const hits = Object.fromEntries(KINDS.map((k) => [k, []]));
  const add = (kind, idx, litAt = null) => {
    hits[kind].push(lineOf(starts, idx));
    if (lits && litAt !== null) {
      const lit = literalAt(src, litAt);
      if (lit)
        lits.push({
          line: lineOf(starts, idx),
          at: lineOf(starts, litAt),
          text: lit[0],
        });
    }
  };
  let m;

  for (m of code.matchAll(/\bwaitForTimeout\s*\(/g)) add("sleeps", m.index);
  for (m of code.matchAll(
    /\bnew\s+Promise\s*(?:<[^>]*>)?\s*\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\{?\s*setTimeout\s*\(\s*\1\s*,\s*([\d_]+)\s*\)/g,
  ))
    if (num(m[2]) >= 100) add("sleeps", m.index);
  for (m of code.matchAll(
    /\bawait\s+(?:setTimeout|sleep|delay|wait|pause)\s*\(\s*([\d_]+)\s*[,)]/g,
  ))
    if (num(m[1]) >= 100) add("sleeps", m.index);

  for (m of code.matchAll(/\.(?:nth\s*\(|(?:first|last)\s*\(\s*\))/g))
    add("positional", m.index);
  for (m of src.matchAll(
    /:(?:nth-child|nth-of-type|nth-last-child|first-child|last-child|first-of-type|last-of-type)\b/g,
  ))
    if (code[m.index] === " ") add("positional", m.index);
  for (m of code.matchAll(/\)\s*\[\s*\d+\s*\]/g)) {
    let depth = 0;
    let j = m.index;
    for (; j >= 0; j--) {
      if (code[j] === ")") depth++;
      else if (code[j] === "(" && --depth === 0) break;
    }
    const name = /([\w$]+)\s*$/.exec(code.slice(Math.max(0, j - 40), j));
    if (name && /^(match|exec|matchAll|if|while|for)$/.test(name[1])) continue;
    add("positional", m.index);
  }
  for (m of code.matchAll(LIST_INDEX)) add("positional", m.index);

  for (m of code.matchAll(SELECTOR_CALLS)) {
    const at = m.index + m[0].length;
    const lit = literalAt(src, at);
    if (lit && lit[1] !== "/" && hasClassToken(lit[0]))
      add("classSelectors", m.index);
  }

  for (m of code.matchAll(ASSERT_CALLS)) {
    const at = m.index + m[0].length;
    const lit = literalAt(src, at);
    if (!lit) continue;
    let text = lit[0];
    if (lit[1] === "/")
      text = text.replace(/\\b|\\s\+?|\^|\$/g, " ").replace(/\\(.)/g, "$1");
    if (lit[1] === "`" && text.includes("${")) continue;
    if (isEnglish(text, 2)) add("englishAsserts", m.index, at);
  }
  for (m of code.matchAll(TEXT_FINDERS)) {
    const at = m.index + m[0].length;
    const lit = literalAt(src, at);
    if (
      lit &&
      isEnglish(lit[1] === "/" ? lit[0].replace(/\\./g, "") : lit[0], 1)
    )
      add("englishAsserts", m.index, at);
  }
  const prose = (at) => {
    const lit = literalAt(src, at);
    if (!lit) return false;
    const parts = lit[1] === "/" ? lit[0].split("|") : [lit[0]];
    return parts.some((p) => proseWords(literalText([p, lit[1]])) >= 2);
  };
  for (m of code.matchAll(TEXT_CALLS))
    if (prose(m.index + m[0].length))
      add("englishAsserts", m.index, m.index + m[0].length);
  for (m of code.matchAll(COMPARES))
    if (
      code[m.index - 1] !== "=" &&
      code[m.index - 1] !== "!" &&
      prose(m.index + m[0].length)
    )
      add("englishAsserts", m.index, m.index + m[0].length);
  for (m of code.matchAll(REGEX_TESTS)) {
    let open = m.index - 1;
    while (open >= 0 && code[open] !== "/" && code[open] !== "\n") open--;
    if (open >= 0 && code[open] === "/" && prose(open))
      add("englishAsserts", m.index, open);
  }
  for (const k of KINDS) hits[k] = [...new Set(hits[k])].sort((a, b) => a - b);
  return hits;
}

export const wordingOnly = (file) =>
  /^tests\/(?:.*\/)?[^/]+\.test\.[^/]+$/.test(file) &&
  !/\.browser\./.test(file);

const listable = (e) =>
  WHY.includes(e?.why) &&
  typeof e?.selector === "string" &&
  e.selector.trim() !== "";

export function countIn(src, file, allow = []) {
  const hits = scan(src);
  if (wordingOnly(file))
    for (const k of KINDS) if (k !== "englishAsserts") hits[k] = [];
  const ok = new Set(
    (Array.isArray(allow) ? allow : [])
      .filter((e) => e?.file === file && listable(e))
      .map((e) => e.selector),
  );
  if (!ok.size) return hits;
  const name = nameAt(src);
  hits.englishAsserts = hits.englishAsserts.filter((n) => !ok.has(name(n)));
  return hits;
}

export function allowedIn(src, entry) {
  if (!listable(entry)) return [];
  const name = nameAt(src);
  return scan(src).englishAsserts.filter((n) => name(n) === entry.selector);
}

function clauseOfField(src, lines, clauses) {
  const ex = /export\s+(?:async\s+)?function\s+expect\s*\(/.exec(src);
  if (!ex || !clauses.length) return () => null;
  const body = src.slice(ex.index);
  const rows = [
    ...body.matchAll(/\{\s*clause:\s*clauses\[(\d+)\]\s*,([^}]*)\}/g),
  ].map((m) => [Number(m[1]), m[2]]);
  const defOf = (id) =>
    [
      ...body.matchAll(
        new RegExp(`(?:^|[^\\w$.])${id.replace(/\$/g, "\\$")}\\s*=(?!=)`, "g"),
      ),
    ]
      .map((m) => {
        const rest = body.slice(m.index);
        const end = rest.search(/;\s*(?:\n|$)/);
        return end < 0 ? rest : rest.slice(0, end);
      })
      .join("\n");
  const reads = (text, seen) => {
    let out = text;
    for (const [id] of text
      .replace(/\.\.\./g, "   ")
      .matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*/g)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const d = defOf(id);
      if (d) out += `\n${reads(d, seen)}`;
    }
    return out;
  };
  const inputs = rows.map(([i, text]) => [i, reads(text, new Set())]);
  const set = /(?:^|[^\w$.])[A-Za-z_$][\w$]*\.(\w+)\s*=(?!=)/;
  return (n) => {
    let f = null;
    for (let at = n - 1; at >= Math.max(0, n - 3) && !f; at--) {
      f = set.exec(lines[at] ?? "")?.[1] ?? null;
      if (at < n - 1 && /;\s*$/.test(lines[at] ?? "")) break;
    }
    if (!f) return null;
    const read = new RegExp(`\\.${f}\\b`);
    const hits = new Set(
      inputs.filter(([, t]) => read.test(t)).map(([i]) => i),
    );
    return hits.size === 1 ? clauses[[...hits][0]] : null;
  };
}

function nameAt(src) {
  const lines = src.split("\n");
  const listed = /export\s+const\s+clauses\s*=\s*\[([\s\S]*?)\n\s*\]/.exec(src);
  const clauses = listed
    ? [
        ...listed[1].matchAll(
          /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`([^`]*)`/g,
        ),
      ].map((m) => m[1] ?? m[2] ?? m[3])
    : [];
  const title = /\b(?:it|test)(?:\.\w+)?\(\s*(["'`])(.+?)\1/;
  const clause = /\bclause:\s*(?:clauses\[(\d+)\]|(["'`])(.+?)\2)/;
  const byField = clauseOfField(src, lines, clauses);
  return (n) => {
    for (let d = 0; d <= 15; d++)
      for (const at of d ? [n - 1 - d, n - 1 + d] : [n - 1]) {
        const m = clause.exec(lines[at] ?? "");
        if (m) return m[1] !== undefined ? clauses[Number(m[1])] : m[3];
      }
    const named = byField(n);
    if (named) return named;
    for (let at = n - 1; at >= 0; at--) {
      const m = title.exec(lines[at]);
      if (m) return m[2];
    }
    return null;
  };
}

export function allowIn(root) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, ALLOW_FILE), "utf8"));
    return Array.isArray(j?.wording) ? j.wording : [];
  } catch {
    return [];
  }
}

export function globRe(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        re += "(?:.*/)?";
      } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

function listFiles(root, globs) {
  const res = globs.map(globRe);
  const out = [];
  const walk = (rel) => {
    let ents;
    try {
      ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(r);
      } else if (e.isFile() && res.some((x) => x.test(r))) out.push(r);
    }
  };
  walk("");
  return out.sort();
}

const countOf = (src, file, allow) => {
  const hits = countIn(src, file, allow);
  return Object.fromEntries(KINDS.map((k) => [k, hits[k]]));
};

export function totals(files) {
  const t = Object.fromEntries(KINDS.map((k) => [k, 0]));
  for (const c of Object.values(files))
    for (const k of KINDS) t[k] += c[k] ?? 0;
  return t;
}

export function compareFile(file, base, head, newFile = false) {
  const failures = [];
  const lower = [];
  for (const k of KINDS) {
    const was = base[k] ?? 0;
    const now = head[k]?.length ?? 0;
    if (now > was)
      failures.push({
        file,
        kind: k,
        base: was,
        head: now,
        newFile,
        lines: head[k],
      });
    else if (now < was) lower.push({ file, kind: k, base: was, head: now });
  }
  return { failures, lower };
}

class GitError extends Error {}

function gitIn(root) {
  return (...args) => {
    const r = spawnSync("git", args, {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
    if (r.error) throw new GitError(`git ${args[0]}: ${r.error.message}`);
    return r;
  };
}

const NO_BASE_HINT =
  "The check needs the history back to where this change and its base meet. " +
  "In CI, check out with fetch-depth: 0 (or fetch the base ref deep enough); " +
  "locally, git fetch --unshallow.";

export function mergeBase(root, base) {
  const git = gitIn(root);
  const ref = git("rev-parse", "--verify", "--quiet", `${base}^{commit}`);
  if (ref.status !== 0)
    throw new GitError(
      `no merge base: ${base} is not a commit in this clone. ${NO_BASE_HINT}`,
    );
  const mb = git("merge-base", ref.stdout.trim(), "HEAD");
  if (mb.status !== 0 || !mb.stdout.trim()) {
    const shallow =
      git("rev-parse", "--is-shallow-repository").stdout.trim() === "true";
    throw new GitError(
      `no merge base between ${base} and HEAD${shallow ? " (this is a shallow clone)" : ""}. ${NO_BASE_HINT}`,
    );
  }
  return mb.stdout.trim();
}

export function changedFiles(root, mb, globs) {
  const res = globs.map(globRe);
  const r = gitIn(root)("diff", "--name-status", "-z", "-M", mb, "HEAD", "--");
  if (r.status !== 0) throw new GitError(`git diff: ${r.stderr.trim()}`);
  const parts = r.stdout.split("\0");
  const out = [];
  for (let i = 0; i < parts.length - 1; ) {
    const status = parts[i++];
    if (/^[RC]/.test(status)) {
      const from = parts[i++];
      const to = parts[i++];
      if (res.some((x) => x.test(to)))
        out.push({ file: to, from: status[0] === "R" ? from : null });
    } else {
      const file = parts[i++];
      if (status === "D") continue;
      if (res.some((x) => x.test(file)))
        out.push({ file, from: status === "A" ? null : file });
    }
  }
  return out.sort((a, b) => (a.file < b.file ? -1 : 1));
}

export function diffLines(root, mb) {
  const r = gitIn(root)(
    "-c",
    "core.quotePath=false",
    "diff",
    "-U0",
    "-M",
    "--no-color",
    "--no-ext-diff",
    mb,
    "HEAD",
    "--",
  );
  if (r.status !== 0) throw new GitError(`git diff: ${r.stderr.trim()}`);
  const added = new Map();
  const removed = [];
  let file = null;
  let left = 0;
  let right = 0;
  let at = 0;
  for (const l of r.stdout.split("\n")) {
    if (left > 0 || right > 0) {
      if (l.startsWith("+")) {
        added.get(file)?.add(at++);
        right--;
      } else if (l.startsWith("-")) {
        removed.push(l.slice(1));
        left--;
      } else if (!l.startsWith("\\")) {
        left--;
        right--;
        at++;
      }
      continue;
    }
    let m;
    if ((m = /^\+\+\+ b\/(.*)$/.exec(l))) {
      file = m[1];
      if (!added.has(file)) added.set(file, new Set());
    } else if (l.startsWith("+++ ")) file = null;
    else if ((m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l))) {
      left = m[1] === undefined ? 1 : Number(m[1]);
      at = Number(m[2]);
      right = m[3] === undefined ? 1 : Number(m[3]);
    }
  }
  return { added, removed };
}

const REGEX_START = /(?:^|[=(,:[!&|?{};]|\breturn)\s*\//g;

export function literalsIn(line) {
  const out = new Set();
  for (let i = 0; i < line.length; i++) {
    const q = line[i];
    if (q !== '"' && q !== "'" && q !== "`") continue;
    const lit = literalAt(line, i);
    if (!lit) break;
    out.add(lit[0]);
    i += lit[0].length + 1;
  }
  for (const m of line.matchAll(REGEX_START)) {
    const lit = literalAt(line, m.index + m[0].length - 1);
    if (lit) out.add(lit[0]);
  }
  return out;
}

export function movedLines(src, gone) {
  const lits = [];
  scan(src, lits);
  return new Set(lits.filter((h) => gone.has(h.text)).map((h) => h.line));
}

export function addedProse(src, file, allow, added, gone) {
  const lits = [];
  scan(src, lits);
  const counted = new Set(countIn(src, file, allow).englishAsserts);
  const lines = lits
    .filter(
      (h) =>
        counted.has(h.line) &&
        (added.has(h.line) || added.has(h.at)) &&
        !gone.has(h.text),
    )
    .map((h) => h.line);
  return [...new Set(lines)].sort((a, b) => a - b);
}

const flat = (s) => s.replace(/\s+/g, "").replace(/,([)\]}])/g, "$1");

export function touchedProse(src, file, allow, added, oldSrc) {
  const lits = [];
  scan(src, lits);
  const counted = new Set(countIn(src, file, allow).englishAsserts);
  const lines = src.split("\n");
  const old = flat(oldSrc);
  const out = new Set();
  for (const h of lits) {
    if (!counted.has(h.line)) continue;
    let start = Math.min(h.line, h.at);
    while (
      start > 1 &&
      h.line - start < 8 &&
      !/[;{}]\s*$/.test(lines[start - 2])
    )
      start--;
    let end = Math.max(h.line, h.at);
    while (
      end < lines.length &&
      end - h.line < 8 &&
      !/;\s*$/.test(lines[end - 1])
    )
      end++;
    let touched = false;
    for (let n = start; n <= end && !touched; n++) touched = added.has(n);
    if (!touched) continue;
    if (!old.includes(flat(lines.slice(start - 1, end).join("\n"))))
      out.add(h.line);
  }
  return [...out].sort((a, b) => a - b);
}

function showAt(root, rev, file) {
  const r = gitIn(root)("show", `${rev}:${file}`);
  if (r.status !== 0)
    throw new GitError(`git show ${rev}:${file}: ${r.stderr.trim()}`);
  return r.stdout;
}

export function judge(root, base, globs) {
  const mb = mergeBase(root, base);
  const files = {};
  const failures = [];
  const lower = [];
  const allowAt = (rev) => {
    const r = gitIn(root)("show", `${rev}:${ALLOW_FILE}`);
    try {
      const w = r.status === 0 ? JSON.parse(r.stdout).wording : [];
      return Array.isArray(w) ? w : [];
    } catch {
      return [];
    }
  };
  const allowBase = allowAt(mb);
  const allowHead = allowAt("HEAD");
  const allowed = allowHead.map((e) => {
    const r = gitIn(root)("show", `HEAD:${e?.file}`);
    return {
      file: e?.file,
      selector: e?.selector,
      why: e?.why,
      lines: r.status === 0 ? allowedIn(r.stdout, e) : [],
    };
  });
  const diff = diffLines(root, mb);
  const gone = new Set(diff.removed.flatMap((r) => [...literalsIn(r)]));
  for (const { file, from } of changedFiles(root, mb, globs)) {
    const was = from ? countOf(showAt(root, mb, from), from, allowBase) : {};
    const head = showAt(root, "HEAD", file);
    const now = countOf(head, file, allowBase);
    const wasN = Object.fromEntries(KINDS.map((k) => [k, was[k]?.length ?? 0]));
    const moved = movedLines(head, gone);
    const fresh = {
      ...now,
      englishAsserts: now.englishAsserts.filter((n) => !moved.has(n)),
    };
    const r = compareFile(file, wasN, now, !from);
    const up = compareFile(file, wasN, fresh, !from).failures;
    failures.push(...up);
    if (!up.some((f) => f.kind === "englishAsserts")) {
      const lines = addedProse(
        head,
        file,
        allowBase,
        diff.added.get(file) ?? new Set(),
        gone,
      );
      if (from)
        for (const n of touchedProse(
          head,
          file,
          allowBase,
          diff.added.get(file) ?? new Set(),
          showAt(root, mb, from),
        ))
          if (!lines.includes(n)) lines.push(n);
      lines.sort((a, b) => a - b);
      if (lines.length)
        failures.push({ file, kind: "englishAsserts", added: true, lines });
    }
    lower.push(...r.lower);
    const row = {};
    for (const k of KINDS)
      if (wasN[k] || now[k].length)
        row[k] = { base: wasN[k], head: now[k].length, lines: now[k] };
    files[file] = row;
  }
  const key = (e) => JSON.stringify([e?.file, e?.selector, e?.why]);
  const onBase = new Set(allowBase.map(key));
  const pending = allowed.filter((e) => !onBase.has(key(e)));
  return { mergeBase: mb, files, failures, lower, allowed, pending };
}

export function reportSince(root, rev, globs) {
  const git = gitIn(root);
  const commit = git("rev-parse", "--verify", "--quiet", `${rev}^{commit}`);
  if (commit.status !== 0)
    throw new GitError(`--since ${rev}: no such commit here`);
  const sha = commit.stdout.trim();
  const ls = git("ls-tree", "-r", "-z", "--name-only", sha);
  if (ls.status !== 0)
    throw new GitError(`git ls-tree ${sha}: ${ls.stderr.trim()}`);
  const res = globs.map(globRe);
  const was = {};
  const al = git("show", `${sha}:${ALLOW_FILE}`);
  let allowSince = [];
  try {
    const w = al.status === 0 ? JSON.parse(al.stdout).wording : [];
    allowSince = Array.isArray(w) ? w : [];
  } catch {
    allowSince = [];
  }
  for (const f of ls.stdout.split("\0").filter(Boolean).sort()) {
    if (!res.some((x) => x.test(f))) continue;
    const hits = countIn(showAt(root, sha, f), f, allowSince);
    const row = {};
    for (const k of KINDS) if (hits[k].length) row[k] = hits[k].length;
    if (Object.keys(row).length) was[f] = row;
  }
  const now = report(root, globs);
  const sum = (row) => KINDS.reduce((n, k) => n + (row?.[k] ?? 0), 0);
  const down = [];
  const up = [];
  for (const file of [
    ...new Set([...Object.keys(was), ...Object.keys(now.files)]),
  ].sort()) {
    const before = sum(was[file]);
    const after = sum(now.files[file]);
    if (after < before) down.push({ file, before, after });
    else if (after > before) up.push({ file, before, after });
  }
  return {
    ...now,
    since: { ref: rev, commit: sha, totals: totals(was), files: was },
    down,
    up,
  };
}

export function report(root, globs) {
  const files = {};
  const allow = allowIn(root);
  for (const f of listFiles(root, globs)) {
    const hits = countIn(fs.readFileSync(path.join(root, f), "utf8"), f, allow);
    const row = {};
    for (const k of KINDS) if (hits[k].length) row[k] = hits[k].length;
    if (Object.keys(row).length) files[f] = row;
  }
  return { totals: totals(files), files };
}

const REPLACED = new Set(["--baseline", "--update", "--init"]);
const USAGE =
  "usage: brittle-ratchet.mjs --base <ref> | --report [--since <ref>] [--root dir] [--files glob]… [--json]";

function parseArgs(argv) {
  const o = { files: [], json: false, report: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--root") o.root = val();
    else if (a === "--files") o.files.push(val());
    else if (a === "--base") o.base = val();
    else if (a === "--report") o.report = true;
    else if (a === "--since") o.since = val();
    else if (a === "--json") o.json = true;
    else if (REPLACED.has(a))
      throw new Error(
        `${a} is gone: there is no hand-kept baseline any more (issue 839). ` +
          "A change is judged against its merge base with --base <ref>; " +
          "totals come from --report.",
      );
    else throw new Error(`unknown argument ${a}`);
  }
  if (!o.base && !o.report)
    throw new Error(
      "pass --base <ref> to judge a change against its merge base, " +
        "or --report for totals per kind",
    );
  if (o.base && o.report)
    throw new Error("--base <ref> and --report don't go together");
  if (o.since !== undefined && !o.report)
    throw new Error("--since <ref> goes with --report");
  return o;
}

function main(argv) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    console.error(`brittle-ratchet: ${e.message}\n${USAGE}`);
    return 2;
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(o.root ?? path.join(here, ".."));
  const globs = o.files.length ? o.files : DEFAULT_FILES;

  if (o.report && o.since !== undefined) {
    let r;
    try {
      r = reportSince(root, o.since, globs);
    } catch (e) {
      if (!(e instanceof GitError)) throw e;
      console.error(`brittle-ratchet: ${e.message}`);
      return 2;
    }
    if (o.json) console.log(JSON.stringify(r, null, 2));
    else {
      const n = (x) => Object.keys(x).length;
      const files = (c) => `${c} file${c === 1 ? "" : "s"}`;
      console.log(
        `brittle-ratchet: since ${o.since} (${r.since.commit.slice(0, 12)}): ${files(n(r.files))} with brittle patterns, was ${n(r.since.files)}`,
      );
      console.log(
        "  (then and now are both counted with this script's patterns)",
      );
      for (const k of KINDS) {
        const d = r.totals[k] - r.since.totals[k];
        console.log(
          `  ${k.padEnd(15)} ${r.since.totals[k]} -> ${r.totals[k]} (${d > 0 ? "+" : ""}${d})`,
        );
      }
      for (const [list, word] of [
        [r.down, "down"],
        [r.up, "up"],
      ]) {
        if (!list.length) continue;
        console.log(`${files(list.length)} went ${word}:`);
        for (const f of list)
          console.log(`  ${f.file}: ${f.before} -> ${f.after}`);
      }
    }
    return 0;
  }

  if (o.report) {
    const r = report(root, globs);
    if (o.json) console.log(JSON.stringify(r, null, 2));
    else {
      console.log(
        `brittle-ratchet: ${Object.keys(r.files).length} files with brittle patterns`,
      );
      for (const k of KINDS) console.log(`  ${k.padEnd(15)} ${r.totals[k]}`);
    }
    return 0;
  }

  let r;
  try {
    r = judge(root, o.base, globs);
  } catch (e) {
    if (!(e instanceof GitError)) throw e;
    console.error(`brittle-ratchet: ${e.message}`);
    return 2;
  }
  if (o.json) {
    console.log(JSON.stringify(r, null, 2));
    return r.failures.length ? 1 : 0;
  }
  const against = `${o.base} (merge base ${r.mergeBase.slice(0, 12)})`;
  if (r.allowed.length) {
    console.log(
      `brittle-ratchet: ${r.allowed.length} business-critical wording exception(s) in ${ALLOW_FILE}:`,
    );
    for (const a of r.allowed)
      console.log(
        `  ${a.file} "${a.selector}" (${a.why}): ${a.lines.length ? `line(s) ${a.lines.join(", ")}` : "no lines"}`,
      );
  }
  if (r.pending.length)
    console.log(
      `brittle-ratchet: ${r.pending.length} new entr${r.pending.length === 1 ? "y" : "ies"} in ${ALLOW_FILE} excuse${r.pending.length === 1 ? "s" : ""} nothing until merged; each needs review`,
    );
  if (r.failures.length) {
    console.error(
      `brittle-ratchet: ${r.failures.length} count(s) went up in files this change touched, against ${against} (issue 839)\n`,
    );
    for (const f of r.failures) {
      const where = f.lines.length === 1 ? "line" : "lines";
      const what = f.added
        ? `${f.kind} new, reworded or edited on changed ${where}`
        : `${f.kind} ${f.base} -> ${f.head}${f.newFile ? " (new file)" : ""}, ${where}`;
      console.error(
        `  ${f.file}: ${what} ${f.lines.join(", ")}\n    ${ADVICE[f.kind]}`,
      );
    }
    console.error("\nRewrite the new lines the way each note says.");
  }
  if (r.lower.length)
    console.log(
      `brittle-ratchet: ${r.lower.length} count(s) went down against ${against}`,
    );
  if (!r.failures.length && !r.lower.length)
    console.log(
      `brittle-ratchet: ${Object.keys(r.files).length} touched file(s), no count went up against ${against}`,
    );
  return r.failures.length ? 1 : 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main(process.argv.slice(2));
