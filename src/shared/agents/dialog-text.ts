import * as crypto from "crypto";
import { redactSecrets } from "../../secrets/redact.js";
import { getRuntime } from "./runtimes.js";
import { screenText, typingCheck } from "./trust-prompt.js";

export interface OpenDialog {
  question: string;
  choices: string[];
  text: string;
  key: string;
}

const CURSOR = /^([ \t]*[❯›▶►→●>][ \t]+)(\S.*)$/u;
const NUMBERED = /^([ \t]*(?:[❯›▶►→●>][ \t]*)?)\d+[.)][ \t]+(\S.*)$/u;
const RULE = /^[ \t]*[─━╭╰┌└═]/u;
const DIVIDER = /^[ \t]*[╌┄╯┘─━]+[ \t]*$/u;
const FOOTER = /\b(?:enter|return) to |\besc to |\(esc\)/i;
const TEXT_LINES = 12;
const TEXT_MAX = 800;
const AFTER_MAX = 4;
const BOXED_CHOICE = /^[ \t]*[│|][ \t]*●[ \t]*\d+[.)][ \t]/mu;

const unboxed = (line: string): string =>
  line.replace(/^([ \t]*)[│|]/u, "$1 ").replace(/[ \t]*[│|][ \t]*$/u, "");

const indent = (line: string): number => line.length - line.trimStart().length;

interface Block {
  from: number;
  to: number;
  choices: string[];
}

function numberedBlock(lines: string[], at: number): Block {
  const column = NUMBERED.exec(lines[at])![1].length;
  const run = (step: 1 | -1): number[] => {
    const found: number[] = [];
    for (let i = at + step; i >= 0 && i < lines.length; i += step) {
      if (NUMBERED.test(lines[i])) found.push(i);
      else if (!lines[i].trim() || indent(lines[i]) <= column) break;
    }
    return found;
  };
  const rows = [...run(-1).reverse(), at, ...run(1)];
  return {
    from: rows[0],
    to: rows[rows.length - 1],
    choices: rows.map((i) => NUMBERED.exec(lines[i])![2]),
  };
}

function plainBlock(lines: string[], at: number): Block {
  const column = CURSOR.exec(lines[at])![1].length;
  const peer = (i: number): boolean =>
    i >= 0 && i < lines.length && indent(lines[i]) === column;
  let from = at;
  let to = at;
  while (peer(from - 1) && lines[from - 1].trim()) from--;
  while (peer(to + 1) && lines[to + 1].trim()) to++;
  return {
    from,
    to,
    choices: lines
      .slice(from, to + 1)
      .map((l) => CURSOR.exec(l)?.[2] ?? l.trim()),
  };
}

function choiceBlock(lines: string[]): Block | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const numbered = NUMBERED.test(lines[i]);
    if (numbered && !/^[ \t]*\d/.test(lines[i])) return numberedBlock(lines, i);
    if (!numbered && CURSOR.test(lines[i])) return plainBlock(lines, i);
  }
  return null;
}

function textAbove(lines: string[], from: number): string[] {
  const found: string[] = [];
  for (let i = from - 1; i >= 0 && found.length < TEXT_LINES; i--) {
    const line = lines[i];
    if (DIVIDER.test(line)) {
      if (/[─━]/u.test(line)) break;
      continue;
    }
    if (RULE.test(line)) break;
    if (line.trim()) found.unshift(line.trim());
  }
  return found;
}

const sameAs = (s: string): string =>
  s
    .toLowerCase()
    .replace(/(?:~|\.{0,2})\/[^\s"'`)]*/g, "/")
    .replace(/\d+/g, "0")
    .replace(/\s+/g, " ")
    .trim();

export function dialogOf(output: string, runtime: string): OpenDialog | null {
  const screen = screenText(output);
  if (
    typingCheck(output, getRuntime(runtime)) !== "dialog" &&
    !BOXED_CHOICE.test(screen)
  )
    return null;
  const lines = screen.split("\n").map(unboxed);
  const block = choiceBlock(lines);
  if (!block || block.choices.length < 2) return null;
  const above = textAbove(lines, block.from);
  if (!above.length) return null;
  const after = lines.slice(block.to + 1).filter((l) => l.trim());
  const asks = [...above].reverse().find((l) => /[?？]/u.test(l));
  if (after.length > AFTER_MAX || (!asks && !after.some((l) => FOOTER.test(l))))
    return null;
  const question = redactSecrets(asks ?? above[0]);
  const choices = block.choices.map((c) => redactSecrets(c.trim()));
  return {
    question,
    choices,
    text: redactSecrets(above.join("\n")).slice(-TEXT_MAX),
    key: crypto
      .createHash("sha256")
      .update(sameAs([question, ...choices].join("\n")))
      .digest("hex")
      .slice(0, 12),
  };
}
