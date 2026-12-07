import { codeOnly } from "./brittle-scan.mjs";

const HOOK = "use(?:Layout|Insertion)?Effect";
const HOOK_RE = new RegExp(`^${HOOK}$`);
const WAIVER = /^\s*\/\/\s*effect:\s*(\S.*?)\s*$/;
const OUTSIDE = /\b(?:subscri\w*|unsubscri\w*|dom|document|window|timers?|timeouts?|intervals?|animation\s+frames?|browser\s+apis?|event\s+listeners?|listeners?|events?|observers?|focus|scroll\w*|resize|media\s+quer\w*|local\s*storage|session\s*storage|storage|clipboard|websockets?|sockets?|workers?|canvas|history|location|title|keyboard|key\s+presses|selection|geolocation|visibility)\b/i;
const NOT_OUTSIDE = /\b(?:fetch\w*|request\w*|server|backend|apis?|rest|graphql|endpoints?|http\w*|query|queries|load\w*|deriv\w*|props?|state|data|users?|sync\w*\s+data)\b/i;
const SERVER_WORK = /\bfetch\s*\(|\baxios\b|\bXMLHttpRequest\b|\$\.ajax\b|\bgraphql\b|\bsupabase\b|\btrpc\b|\bqueryClient\b|\.json\s*\(\s*\)|\.then\s*\(|\bawait\b|\basync\b|\b(?:ky|got|client|api|http)\s*\.\s*(?:get|post|put|patch|delete|request)\s*\(/;
const BRACKET_FETCH = /\[\s*(["'`])(?:fetch|ajax|get|post|request)\1\s*\]\s*\(/;
const BRACKET_CALL = new RegExp(`\\[\\s*(["'\`])${HOOK}\\1\\s*\\]\\s*\\(`, "g");

function closeParen(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return code.length;
}

export function waiverOf(lines, lineIndex) {
  const above = lines[lineIndex - 1];
  if (above === undefined) return null;
  const m = WAIVER.exec(above);
  return m ? m[1] : null;
}

const esc = (s) => s.replace(/[$]/g, "\\$");

export function hookNames(code) {
  const names = new Set(["useEffect", "useLayoutEffect", "useInsertionEffect"]);
  const spec = (list) => {
    for (const part of list.split(",")) {
      const m = /^\s*(?:type\s+)?([\w$]+)\s*(?:(?:as|:)\s*([\w$]+))?\s*$/.exec(part.replace(/=.*$/s, ""));
      if (m && HOOK_RE.test(m[1])) names.add(m[2] ?? m[1]);
    }
  };
  for (const m of code.matchAll(/\bimport\s+(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\b/g)) spec(m[1]);
  for (const m of code.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}\s*=/g)) spec(m[1]);
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*[\w$]+\s*\.\s*(use(?:Layout|Insertion)?Effect)\b/g)) names.add(m[1]);
  return names;
}

export function effects(src) {
  if (!src.includes("Effect")) return [];
  const code = codeOnly(src);
  const lines = src.split("\n");
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === "\n") starts.push(i + 1);
  const lineAt = (off) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= off) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const names = [...hookNames(code)].map(esc).join("|");
  const call = new RegExp(`(?<![\\w$])(?:[\\w$]+\\s*\\.\\s*${HOOK}|(?<![.\\w$]\\s*)(?:${names}))\\s*\\(`, "g");
  const opens = [];
  for (let m; (m = call.exec(code)); ) {
    opens.push({ at: m.index, open: m.index + m[0].length - 1 });
  }
  for (let m; (m = BRACKET_CALL.exec(src)); ) {
    if (code[m.index] !== "[") continue;
    opens.push({ at: m.index, open: m.index + m[0].length - 1 });
  }
  BRACKET_CALL.lastIndex = 0;
  const out = [];
  for (const { at, open } of opens.sort((a, b) => a.at - b.at)) {
    const end = closeParen(code, open);
    const line = lineAt(at);
    const waiver = waiverOf(lines, line);
    const body = code.slice(open, end + 1);
    out.push({ line: line + 1, waiver, serverWork: SERVER_WORK.test(body) || BRACKET_FETCH.test(src.slice(open, end + 1)), body: src.slice(open, end + 1).replace(/\s+/g, " ") });
  }
  return out;
}

const waived = (w) => !!w && OUTSIDE.test(w) && !NOT_OUTSIDE.test(w);

export const counts = (e) => e.serverWork || !waived(e.waiver);

export const count = (src) => effects(src).filter(counts).map((e) => e.line);

export function fresh(files) {
  const seen = new Map();
  for (const f of files) if (f.base !== null) for (const e of effects(f.base)) seen.set(e.body, (seen.get(e.body) ?? 0) + 1);
  const out = [];
  for (const f of files) {
    if (f.head === null) continue;
    for (const e of effects(f.head)) {
      const n = seen.get(e.body) ?? 0;
      if (n > 0) { seen.set(e.body, n - 1); continue; }
      if (counts(e)) out.push({ path: f.path, line: e.line });
    }
  }
  return out;
}
