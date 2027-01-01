const el = (tag, text) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*)/;

function inline(node, text) {
  for (const part of text.split(INLINE)) {
    if (!part) continue;
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`"))
      node.append(el("code", part.slice(1, -1)));
    else if (part.length > 4 && part.startsWith("**") && part.endsWith("**"))
      node.append(el("strong", part.slice(2, -2)));
    else node.append(part);
  }
  return node;
}

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^#{1,6}\s+(.*)$/;
const ITEM = /^\s*([-*+]|\d{1,9}[.)])\s+(.*)$/;
const RULE_ROW = /^\s*\|?[\s:|-]*-[\s:|-]*$/;
const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

const tableAt = (lines, i) =>
  lines[i].includes("|") && RULE_ROW.test(lines[i + 1] ?? "");

function row(tag, line) {
  const tr = el("tr");
  for (const c of cells(line)) tr.append(inline(el(tag), c));
  return tr;
}

export function safeMarkdown(text) {
  const out = document.createDocumentFragment();
  const lines = String(text).split("\n");
  const starts = (i) =>
    FENCE.test(lines[i]) ||
    HEADING.test(lines[i]) ||
    ITEM.test(lines[i]) ||
    tableAt(lines, i);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
    } else if (FENCE.test(line)) {
      const code = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++)
        code.push(lines[i]);
      i++;
      const pre = el("pre");
      pre.append(el("code", code.join("\n")));
      out.append(pre);
    } else if (HEADING.test(line)) {
      out.append(inline(el("h3"), HEADING.exec(line)[1]));
      i++;
    } else if (tableAt(lines, i)) {
      const table = el("table");
      table.append(row("th", line));
      for (i += 2; i < lines.length && lines[i].includes("|"); i++)
        table.append(row("td", lines[i]));
      const wrap = el("div");
      wrap.className = "agread-wide";
      wrap.append(table);
      out.append(wrap);
    } else if (ITEM.test(line)) {
      const list = el(/^\s*\d/.test(line) ? "ol" : "ul");
      for (; i < lines.length && ITEM.test(lines[i]); i++)
        list.append(inline(el("li"), ITEM.exec(lines[i])[2]));
      out.append(list);
    } else {
      const p = inline(el("p"), line);
      for (i++; i < lines.length && lines[i].trim() && !starts(i); i++) {
        p.append(el("br"));
        inline(p, lines[i]);
      }
      out.append(p);
    }
  }
  return out;
}
