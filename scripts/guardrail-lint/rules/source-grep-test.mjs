import { codeOnly } from "./brittle-scan.mjs";

const SOURCE_EXT = /\.(?:[cm]?[jt]sx?|py|sh|css|html?|vue|svelte|go|rs|rb)$/;
const SRC_DIR = /(?:^|\/)src(?:\/|$)/;
const NOT_SOURCE = /fixture|testdata/i;
const DATA_EXT = /\.(?:json|jsonc|md|mdx|ya?ml|txt|csv|toml|lock|log|env)$/;
const SELF = /^\s*(?:__filename|import\.meta\.filename|fileURLToPath\(\s*import\.meta\.url\s*\))\s*(?:,|$)/;
const LITERAL = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g;
const READS = /\b(?:readFileSync|readFile|Bun\.file)\s*\(/g;
const RUNS = /\b(?:execFileSync|execFile|execSync|exec|spawnSync|spawn|execa)\s*\(/g;
const GREP_CMD = /^(?:grep|rg|ag)$/;
const GREP_LINE = /^\s*(?:grep|rg|ag|git\s+grep)\b/;
const DECL = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g;
const FOR_OF = /\bfor\s*(?:await\s*)?\(\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s+of\b/g;
const PIPED = /\binput\s*:/;
const PATH_EXPR = /^\s*(?:(?:path\.)?(?:join|resolve)\s*\(|new\s+URL\s*\(|fileURLToPath\s*\(|["'`]|[\w$.]+\s*$)/;
const TEMP = /\b(?:tmpdir|mkdtempSync|mkdtemp)\s*\(/;
const WRITES = /\b(?:writeFileSync|writeFile|appendFileSync|copyFileSync)\s*\(\s*([\w$.]+)\s*,/g;
const IN_PAGE = String.raw`(?:\b(?:[a-z]{1,2}|page|frame|handle|[A-Za-z_$][\w$]*(?:Page|Frame|Locator|locator))|\))\s*\.\s*evaluate\s*\(`;
const LOADS = new RegExp(String.raw`\b(?:setContent|addStyleTag|addScriptTag|addInitScript)\s*\(|` + IN_PAGE, "g");
const CONTINUES = /^\n\s*(?:\.|\+|\?|:|\|\||&&)/;
const USED = /(?:\b(?:body|contents?|source)\s*:|\b(?:runInContext|runInNewContext|runInThisContext|Script|Function|eval|addScriptTag|addInitScript|end|send|write)\s*\()\s*$/;
const USED_IN_PAGE = new RegExp(IN_PAGE + String.raw`\s*$`);

const literals = (raw) => [...raw.matchAll(LITERAL)].map((m) => m[1] ?? m[2] ?? m[3]);

function closeParen(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return i;
  }
  return code.length;
}

function statementEnd(code, from) {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (--depth < 0) return i;
    } else if (depth === 0 && (c === ";" || (c === "\n" && !CONTINUES.test(code.slice(i, i + 200)) && !/[=+,(?:|&]\s*$/.test(code.slice(Math.max(0, i - 40), i))))) return i;
  }
  return code.length;
}

function namesSource(code, names) {
  for (const n of names) if (new RegExp(`(?<![\\w$.])${n.replace(/\$/g, "\\$")}(?![\\w$])`).test(code)) return true;
  return false;
}

function pointsAtSource(raw, code, names) {
  if (NOT_SOURCE.test(raw)) return false;
  if (SELF.test(code)) return true;
  const lits = literals(raw);
  if (lits.some((s) => DATA_EXT.test(s))) return false;
  if (lits.some((s) => SOURCE_EXT.test(s) || SRC_DIR.test(s))) return true;
  return namesSource(code, names);
}

export function check(src) {
  const code = codeOnly(src);
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") starts.push(i + 1);
  const lineOf = (idx) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= idx) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  const decls = [...code.matchAll(DECL)].map((m) => {
    const from = m.index + m[0].length;
    const end = statementEnd(code, from);
    return { name: m[1], at: m.index, from, end, raw: src.slice(from, end), code: code.slice(from, end) };
  });
  const paths = decls.filter((d) => PATH_EXPR.test(d.code));
  const grow = (set, test) => {
    for (let grew = true; grew; ) {
      grew = false;
      for (const d of paths)
        if (!set.has(d.name) && test(d, set)) {
          set.add(d.name);
          grew = true;
        }
    }
    return set;
  };
  const made = new Set([...code.matchAll(WRITES)].map((m) => m[1]));
  for (const d of decls) if (TEMP.test(d.code)) made.add(d.name);
  grow(made, (d, set) => namesSource(d.code, set));
  const names = grow(new Set(), (d, set) => !namesSource(d.code, made) && pointsAtSource(d.raw, d.code, set));
  const loops = [];
  for (const m of code.matchAll(FOR_OF)) {
    const from = m.index + m[0].length;
    const head = closeParen(code, code.lastIndexOf("(", from));
    if (!pointsAtSource(src.slice(from, head), code.slice(from, head), names)) continue;
    const start = head + 1 + code.slice(head + 1).search(/\S/);
    loops.push({ name: m[1], from: head, to: code[start] === "{" ? closeParen(code.replace(/[{}]/g, (c) => (c === "{" ? "(" : ")")), start) : statementEnd(code, start) });
  }
  const inLoop = (at) => new Set(loops.filter((l) => at > l.from && at < l.to).map((l) => l.name));

  const loadCalls = [...code.matchAll(LOADS)].map((m) => [m.index, closeParen(code, m.index + m[0].length - 1)]);
  const inStyle = (i) => {
    const open = code.lastIndexOf("${", i);
    if (open < 0 || code.slice(open, i).includes("}")) return false;
    const before = src.slice(Math.max(0, i - 4000), i);
    return before.lastIndexOf("<style") > before.lastIndexOf("</style>");
  };
  const uses = (d) =>
    [...code.matchAll(new RegExp(`(?<![\\w$.])${d.name.replace(/\$/g, "\\$")}(?![\\w$])`, "g"))]
      .map((u) => u.index)
      .filter((i) => i < d.at || i > d.end);
  const loaded = new Set();
  for (let grew = true; grew; ) {
    grew = false;
    for (const d of decls) {
      if (loaded.has(d.name)) continue;
      const at = uses(d);
      const feeds = (i) =>
        loadCalls.some(([a, b]) => i > a && i < b) ||
        inStyle(i) ||
        decls.some((o) => o.name !== d.name && loaded.has(o.name) && i >= o.from && i <= o.end);
      if (at.length && at.every(feeds)) {
        loaded.add(d.name);
        grew = true;
      }
    }
  }
  const holder = (at) => decls.filter((d) => at >= d.from && at < d.end).sort((a, b) => b.from - a.from)[0];

  const hits = [];
  const hit = (at, close) => hits.push({ line: lineOf(at), end: lineOf(close) });
  for (const m of code.matchAll(READS)) {
    const open = m.index + m[0].length - 1;
    const close = closeParen(code, open);
    const arg = code.slice(open + 1, close);
    const lead = code.slice(Math.max(0, m.index - 60), m.index).replace(/\b(?:fs|fsp|promises)\.\s*$/, "");
    if (USED.test(lead) || USED_IN_PAGE.test(lead) || loadCalls.some(([a, b]) => m.index > a && m.index < b)) continue;
    if (namesSource(arg, made) || loaded.has(holder(m.index)?.name)) continue;
    if (pointsAtSource(src.slice(open + 1, close), arg, new Set([...names, ...inLoop(m.index)]))) hit(m.index, close);
  }
  for (const m of code.matchAll(RUNS)) {
    const open = m.index + m[0].length - 1;
    const close = closeParen(code, open);
    const args = code.slice(open + 1, close);
    if (PIPED.test(args) || namesSource(args, made)) continue;
    const lits = literals(src.slice(open + 1, close));
    const greps =
      GREP_CMD.test(lits[0] ?? "") ||
      GREP_LINE.test(lits[0] ?? "") ||
      (lits[0] === "git" && lits[1] === "grep");
    if (greps) hit(m.index, close);
  }
  return hits.sort((a, b) => a.line - b.line);
}
