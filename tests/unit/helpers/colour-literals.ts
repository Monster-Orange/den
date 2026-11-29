
export const HEX =
  /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;

const COMMENT = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(?<![:\w"'`\\/])\/\/[^\n]*/g;

function commentRanges(text: string): [number, number][] {
  return [...text.matchAll(COMMENT)].map((m) => [
    m.index!,
    m.index! + m[0].length,
  ]);
}

function issueNumber(text: string, at: number, from: number, hex: string) {
  if (!/^#\d+$/.test(hex)) return false;
  const before = text
    .slice(from, at)
    .replace(/^(?:\/\*+|<!--|\/\/+)/, "")
    .split("\n")
    .pop()!
    .replace(/^\s*\*?/, "")
    .trimEnd();
  return before === "" || before.endsWith("(") || /\bissue$/i.test(before);
}

export function colourLiterals(text: string): { line: number; hex: string }[] {
  const ranges = commentRanges(text);
  const out: { line: number; hex: string }[] = [];
  for (const m of text.matchAll(HEX)) {
    const at = m.index!;
    const c = ranges.find(([a, b]) => at >= a && at < b);
    if (c && issueNumber(text, at, c[0], m[0])) continue;
    out.push({ line: text.slice(0, at).split("\n").length, hex: m[0] });
  }
  return out;
}
