import { posix } from "node:path";
import { codeOnly } from "./brittle-scan.mjs";

const TEST = /(?<![\w$.])(?:it|test)(?:\.(?:only|concurrent|failing|serial))*\s*(\.each)?\s*([(`])/g;
const ASSERT =
  /\bthrow\b|\b(?:sinon|chai)\.(?:assert|expect)\b|(?<![\w$.])(?:expect|assert)\w*\s*[.(]|\.should\b|(?<![\w$.])t\.(?:assert|is|not|true|false|deepEqual|notDeepEqual|equal|notEqual|throws|notThrows|rejects|ok|fail|snapshot|plan|like|regex)\b/;
const HELPER_PATH = /helpers?\b|\/tests?\/|\.test\b|\bspec\b|support|fixtures?|harness|e2e|assert|expect/i;
const IMPORT = /\bimport\s+(?:type\s+)?([^;]*?)\s+from\s+["']([^"']+)["']/g;
const REQUIRE = /\b(?:const|let|var)\s+([^=;]+?)\s*=\s*require\(\s*["']([^"']+)["']\s*\)/g;
const FUNC = /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*(?:<[^>()]*>)?\s*\(/g;
const FOR_OF = /\bfor\s*\(\s*(?:const|let|var)\s+([^;]*?)\s+of\b/g;
const INDEXED_CALL = /\]\s*!?\s*\(/;
const HOOK = /(?<![\w$.])(?:beforeEach|afterEach)\s*\(/g;
const SKIPPED = /^\s*\{[^}]*\b(?:skip|todo)\s*[:,}]/;
const ARROW = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?=(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>))/g;

function match(code, open) {
  const pairs = { "(": ")", "[": "]", "{": "}" };
  const want = [pairs[code[open]]];
  for (let i = open + 1; i < code.length; i++) {
    const c = code[i];
    if (pairs[c]) want.push(pairs[c]);
    else if (c === want[want.length - 1]) {
      want.pop();
      if (!want.length) return i;
    }
  }
  return code.length;
}

function bodyEnd(code, from) {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (--depth < 0) return i;
      if (depth === 0 && c === "}" && /^\s*(?:\n|;|$)/.test(code.slice(i + 1, i + 3))) return i + 1;
    } else if (depth === 0 && c === ";") return i;
  }
  return code.length;
}

function boundNames(clause) {
  const names = [];
  const inner = /\{([^}]*)\}/.exec(clause);
  if (inner)
    for (const part of inner[1].split(","))
      names.push(part.split(/\s+as\s+|:/).pop().trim());
  const outer = clause.replace(/\{[^}]*\}/, "").replace(/\*\s+as\s+/, "");
  for (const part of outer.split(",")) names.push(part.trim());
  return names.filter((n) => /^[A-Za-z_$][\w$]*$/.test(n));
}

const calls = (code, names) => {
  for (const n of names)
    if (new RegExp(`(?<![\\w$.])${n.replace(/\$/g, "\\$")}\\s*[(\`]`).test(code)) return true;
  return false;
};

export function check(src, path = "") {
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

  const asserting = new Set();
  for (const re of [IMPORT, REQUIRE])
    for (const m of src.matchAll(re)) if (HELPER_PATH.test(m[2]) || (m[2].startsWith(".") && HELPER_PATH.test(`/${posix.join(posix.dirname(path), m[2])}`))) for (const n of boundNames(m[1])) asserting.add(n);

  const funcs = [];
  for (const m of code.matchAll(FUNC)) {
    const params = code.indexOf("(", m.index + m[0].length - 1);
    const brace = code.indexOf("{", match(code, params));
    if (brace >= 0) funcs.push({ name: m[1], body: code.slice(brace, match(code, brace) + 1) });
  }
  for (const m of code.matchAll(ARROW)) {
    const from = m.index + m[0].length;
    funcs.push({ name: m[1], body: code.slice(from, bodyEnd(code, from)) });
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const f of funcs)
      if (!asserting.has(f.name) && (ASSERT.test(f.body) || calls(f.body, asserting))) {
        asserting.add(f.name);
        grew = true;
      }
  }

  const hooked = [...code.matchAll(HOOK)].some((m) => {
    const open = m.index + m[0].length - 1;
    return ASSERT.test(code.slice(open, match(code, open)));
  });
  if (hooked) return [];
  const fileAsserts = ASSERT.test(code);
  const live = (fn) => {
    let out = fn;
    for (const re of [ARROW, FUNC])
      for (const m of fn.matchAll(re)) {
        const from = m.index + m[0].length;
        const brace = re === FUNC ? fn.indexOf("{", match(fn, fn.indexOf("(", from - 1))) : from;
        if (brace < 0) continue;
        const end = re === FUNC ? match(fn, brace) + 1 : bodyEnd(fn, from);
        const rest = fn.slice(0, m.index) + fn.slice(end);
        if (!calls(rest, [m[1]])) out = out.slice(0, from) + " ".repeat(Math.max(0, end - from)) + out.slice(end);
      }
    return out;
  };
  const rowNames = [...code.matchAll(FOR_OF)].flatMap((m) => m[1].match(/[A-Za-z_$][\w$]*/g) ?? []);
  const fromTable = (fn) => fileAsserts && (INDEXED_CALL.test(fn) || calls(fn, rowNames));

  const hits = [];
  for (const m of code.matchAll(TEST)) {
    let open = m.index + m[0].length - 1;
    if (m[1]) {
      const end = code[open] === "`" ? code.indexOf("`", open + 1) : match(code, open);
      open = code.slice(end + 1).search(/\S/) + end + 1;
      if (code[open] !== "(") continue;
    } else if (code[open] !== "(") continue;
    const close = match(code, open);
    const args = code.slice(open + 1, close);
    let depth = 0;
    let comma = -1;
    for (let i = 0; i < args.length && comma < 0; i++) {
      const c = args[i];
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      else if (c === "," && depth === 0) comma = i;
    }
    if (comma < 0) continue;
    const fn = live(args.slice(comma + 1));
    if (SKIPPED.test(fn)) continue;
    const ref = /^\s*([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(fn);
    const checks = ref ? asserting.has(ref[1]) : ASSERT.test(fn) || calls(fn, asserting) || fromTable(fn);
    if (!checks) hits.push({ line: lineOf(m.index), end: lineOf(close) });
  }
  return hits;
}
