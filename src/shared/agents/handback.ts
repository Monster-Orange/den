
export const HANDBACK_PARTS = [
  "URL",
  "Machine",
  "Branch",
  "What changed",
  "What to click",
  "Decisions",
] as const;
export type HandbackPart = (typeof HANDBACK_PARTS)[number];

export interface HandbackResult {
  ok: boolean;
  problems: string[];
}

export const ID_PATTERNS = [/#\d+/g, /\b[A-Z]{1,4}-?\d+(?:\.\d+)?\b/g];

const LABEL = new RegExp(
  `^\\s*(?:[-*+]\\s+)?(#{1,6}\\s+)?(?:\\*\\*|__)?(${HANDBACK_PARTS.map((p) =>
    p.replace(/ /g, "\\s+"),
  ).join("|")})(?:\\*\\*|__)?\\s*(:)?(?:\\*\\*|__)?\\s*(.*)$`,
  "i",
);

export const HANDBACK_HEADING = /^\s*#{1,6}\s*hand-?\s?back\b/im;

export function looksLikeHandback(text: string): boolean {
  return HANDBACK_HEADING.test(text);
}

interface Parts {
  found: Map<HandbackPart, string[]>;
  literal: Set<number>;
}

function canonical(label: string): HandbackPart {
  const l = label.replace(/\s+/g, " ").toLowerCase();
  return HANDBACK_PARTS.find((p) => p.toLowerCase() === l)!;
}

function splitParts(lines: string[]): Parts {
  const found = new Map<HandbackPart, string[]>();
  const literal = new Set<number>();
  let cur: HandbackPart | null = null;
  let fence = false;
  lines.forEach((line, n) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = fence ? null : LABEL.exec(line);
    if (m && (m[3] || (m[1] && !m[4].trim()))) {
      cur = canonical(m[2]);
      const body = m[4].trim();
      found.set(cur, body ? [body] : []);
      if (cur === "URL" || cur === "Branch") literal.add(n);
      return;
    }
    if (/^\s*#{1,6}\s/.test(line)) {
      cur = null;
      return;
    }
    if (!cur) return;
    if (line.trim()) found.get(cur)!.push(line.trim());
    if (cur === "URL" || cur === "Branch") literal.add(n);
  });
  return { found, literal };
}

const SLASHED = /[^\s()[\]{}<>"'`,;]*\/[^\s()[\]{}<>"'`,;]*/g;

function isPath(run: string): boolean {
  let t = run;
  for (const re of ID_PATTERNS) t = t.replace(new RegExp(re.source, "g"), " ");
  return /[A-Za-z0-9]/.test(t);
}

function prose(line: string): string {
  const blank = (s: string) => " ".repeat(s.length);
  return line
    .replace(/`[^`]*`/g, blank)
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, blank)
    .replace(/\bwww\.\S+/gi, blank)
    .replace(SLASHED, (run) => (isPath(run) ? blank(run) : run));
}

const WORD = /[A-Za-z][A-Za-z'’]*(?:-[A-Za-z]+)*/g;

function wordCount(s: string): number {
  let t = s;
  for (const re of ID_PATTERNS) t = t.replace(new RegExp(re.source, "g"), " ");
  return (t.match(WORD) ?? []).length;
}

export function isGlossed(line: string, start: number, end: number): boolean {
  const after = line.slice(end);
  const paren = /^\s*\(([^)]*)\)/.exec(after);
  if (paren && wordCount(paren[1]) >= 2) return true;
  const colon = /^\s*(?::|\s[-–—])\s*(.*)$/.exec(after);
  if (colon && wordCount(colon[1].split(/[.;!?]/)[0]) >= 2) return true;
  const open = line.lastIndexOf("(", start);
  const close = line.indexOf(")", end);
  if (open >= 0 && close >= 0 && line.slice(open, start).indexOf(")") < 0) {
    const inside = line.slice(open + 1, close);
    const before = line.slice(0, open);
    if (wordCount(inside) === 0 && /[A-Za-z][A-Za-z'’]*\s*$/.test(before))
      return true;
  }
  return false;
}

export function idsInNames(names: readonly (string | undefined)[]): string[] {
  const out = new Set<string>();
  for (const n of names)
    for (const re of ID_PATTERNS)
      for (const m of String(n ?? "").matchAll(new RegExp(re.source, "g")))
        out.add(m[0]);
  return [...out];
}

export function bareIds(
  text: string,
  skipLines: Set<number> = new Set(),
  known: ReadonlySet<string> = new Set(),
): string[] {
  const glossed = new Set<string>();
  const bare: string[] = [];
  let fence = false;
  text.split(/\r?\n/).forEach((raw, n) => {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      return;
    }
    if (fence || skipLines.has(n)) return;
    const line = prose(raw);
    const hits: { id: string; start: number; end: number }[] = [];
    for (const re of ID_PATTERNS)
      for (const m of line.matchAll(new RegExp(re.source, "g")))
        hits.push({ id: m[0], start: m.index!, end: m.index! + m[0].length });
    hits.sort((a, b) => a.start - b.start);
    for (const h of hits) {
      if (glossed.has(h.id) || known.has(h.id)) continue;
      if (isGlossed(line, h.start, h.end)) glossed.add(h.id);
      else if (!bare.includes(h.id)) bare.push(h.id);
    }
  });
  return bare;
}

const QUESTION_WORD = /^(what|which|how|why|when|where|who|whom|whose)\b/i;

function decisionProblems(items: string[]): string[] {
  if (items.length === 1 && /^(none|no decisions?|nothing)\.?$/i.test(items[0]))
    return [];
  if (!items.length)
    return [
      "Decisions is empty. List each as a numbered yes/no question, or say none.",
    ];
  const out: string[] = [];
  for (const it of items) {
    const m = /^(\d+)[.)]\s+(.*)$/.exec(it);
    const q = (m ? m[2] : it.replace(/^[-*+]\s+/, "")).trim();
    const show = q.length > 60 ? `${q.slice(0, 57)}...` : q;
    if (!m)
      out.push(`Decision "${show}" is not numbered. Number it: 1., 2., …`);
    else if (!q.endsWith("?"))
      out.push(`Decision "${show}" is not a question. End it with "?".`);
    else if (QUESTION_WORD.test(q) || /\sor\s/i.test(q))
      out.push(
        `Decision "${show}" is not a yes/no question. Ask it so yes or no answers it.`,
      );
  }
  return out;
}

export function checkHandback(
  text: string,
  known: ReadonlySet<string> = new Set(),
): HandbackResult {
  const lines = String(text ?? "").split(/\r?\n/);
  const { found, literal } = splitParts(lines);
  const problems: string[] = [];
  for (const part of HANDBACK_PARTS) {
    const body = found.get(part);
    if (body === undefined) {
      problems.push(`Missing "${part}:". Add it.`);
      continue;
    }
    if (part === "Decisions") {
      problems.push(...decisionProblems(body));
      continue;
    }
    if (!body.join(" ").trim())
      problems.push(`"${part}:" is empty. Fill it in.`);
    else if (
      part === "URL" &&
      !body.join(" ").includes("://") &&
      !/^\s*none\b/i.test(body.join(" "))
    )
      problems.push(
        `"URL:" has no link. Give the full address, with http:// or https://, or say none if this work has no page.`,
      );
  }
  for (const id of bareIds(lines.join("\n"), literal, known))
    problems.push(
      `"${id}" is not explained. Say what it is, e.g. "${id} (what it is)".`,
    );
  return { ok: problems.length === 0, problems };
}
