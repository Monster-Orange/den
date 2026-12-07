// block naming a copyright or a license), and directives to tools (eslint, @ts-, prettier, coverage, effect:…).
import { codeOnly } from "./brittle-scan.mjs";

const JS_DIRECTIVE =
  /^\s*(?:eslint(?:-|\s|$)|@ts-|prettier-ignore\b|(?:istanbul|c8|v8)\s+ignore\b|@jest-environment\s|<reference\s|jshint\s|@license\b|@preserve\b|effect:\s)/;
const JS_BLOCK_DIRECTIVE = /^\s*\/\*\s*(?:global|globals|exported)\s/;
const HASH_DIRECTIVE = /^\s*(?:shellcheck\s|noqa\b|type:\s*ignore\b|pylint:\s|pyright:\s|mypy:\s|-\*-)/;
const LICENSE = /\b(?:copyright|licen[cs]ed?|spdx-license-identifier)\b/i;

const words = (text) => text.replace(/^\s*(?:\/\/+|\/\*+|\*+\/?|#+)?/, "").replace(/\*+\/\s*$/, "");
const jsCounts = (text) => /\w/.test(text) && !JS_DIRECTIVE.test(words(text)) && !JS_BLOCK_DIRECTIVE.test(text);
const hashCounts = (text) => /\w/.test(text) && !HASH_DIRECTIVE.test(text);

function jsComments(src) {
  const lines = src.split("\n");
  const marks = codeOnly(src).split("\n");
  const rows = lines.map((line, i) => {
    const m = marks[i] ?? "";
    let comment = "";
    let code = "";
    for (let j = 0; j < line.length; j++) {
      if (m[j] === "\u0001") comment += line[j];
      else if (!/\s/.test(line[j])) code += line[j];
    }
    return { comment, code };
  });
  const shebang = lines[0]?.startsWith("#!") ? 1 : 0;
  if (shebang) rows[0] = { comment: "", code: "" };
  let start = shebang;
  while (start < rows.length && !rows[start].comment && !rows[start].code) start++;
  let end = start;
  while (end < rows.length && rows[end].comment && !rows[end].code) end++;
  const header = rows.slice(start, end).map((r) => r.comment).join("\n");
  const skip = end > start && LICENSE.test(header) ? [start, end] : [0, 0];
  const out = [];
  rows.forEach((r, i) => {
    if (i >= skip[0] && i < skip[1]) return;
    if (r.comment && jsCounts(r.comment)) out.push(i + 1);
  });
  return out;
}

function hashComments(src) {
  const lines = src.split("\n");
  let i = lines[0]?.startsWith("#!") ? 1 : 0;
  const first = i;
  while (i < lines.length && /^\s*#/.test(lines[i])) i++;
  const skip = LICENSE.test(lines.slice(first, i).join("\n")) ? [first, i] : [0, 0];
  const out = [];
  lines.forEach((line, n) => {
    if (n >= skip[0] && n < skip[1]) return;
    const m = /^\s*#(?!!)(.*)$/.exec(line);
    if (m && hashCounts(m[1])) out.push(n + 1);
  });
  return out;
}

export const count = (src, path = "") => (/\.(?:py|sh|bash|zsh)$/.test(path) ? hashComments(src) : jsComments(src));
