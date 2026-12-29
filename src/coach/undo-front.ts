import * as yaml from "yaml";

const REST = /^[ \t]*(#.*)?$/;

function pairOf(front: string, key: string) {
  const map = yaml.parseDocument(front).contents;
  if (!yaml.isMap(map)) return null;
  return (
    map.items.find((p) => yaml.isScalar(p.key) && p.key.value === key) ?? null
  );
}

const rangeOf = (node: unknown): [number, number] | null =>
  yaml.isNode(node) && node.range ? [node.range[0], node.range[1]] : null;

const splice = (text: string, from: number, to: number, put = ""): string =>
  text.slice(0, from) + put + text.slice(to);

function dropLine(front: string, at: number, end: number): string | null {
  const from = front.lastIndexOf("\n", at) + 1;
  const next = front.indexOf("\n", end);
  const to = next < 0 ? front.length : next;
  const rest = REST.exec(front.slice(end, to));
  if (!rest) return null;
  if (rest[1])
    return splice(
      front,
      from,
      to,
      /^[ \t]*/.exec(front.slice(from))![0] + rest[1],
    );
  return next < 0
    ? front.slice(0, Math.max(0, from - 1))
    : splice(front, from, to + 1);
}

function dropInline(front: string, [from, to]: [number, number]): string {
  const after = /^[ \t]*,[ \t]*/.exec(front.slice(to));
  if (after) return splice(front, from, to + after[0].length);
  const before = /,[ \t]*$/.exec(front.slice(0, from));
  return splice(front, from - (before?.[0].length ?? 0), to);
}

function dropRule(front: string, rule: string): string | null {
  const seq = pairOf(front, "allowed_commands")?.value;
  if (!yaml.isSeq(seq)) return null;
  const item = seq.items.find((i) => yaml.isScalar(i) && i.value === rule);
  const range = rangeOf(item);
  if (!range) return null;
  if (seq.flow) return dropInline(front, range);
  const dash = front.lastIndexOf("\n", range[0]) + 1;
  if (!/^[ \t]*-[ \t]+$/.test(front.slice(dash, range[0]))) return null;
  return dropLine(front, range[0], range[1]);
}

function dropEmptyList(front: string): string | null {
  const pair = pairOf(front, "allowed_commands");
  const key = rangeOf(pair?.key);
  if (!pair || !key) return front;
  const seq = pair.value;
  if (yaml.isSeq(seq) && seq.items.length) return front;
  const flow = yaml.isSeq(seq) && seq.flow ? rangeOf(seq) : null;
  const colon = front.indexOf(":", key[1]) + 1;
  return dropLine(front, key[0], flow ? flow[1] : colon);
}

export function dropRules(front: string, rules: string[]): string | null {
  let out = front;
  for (const rule of rules)
    do {
      const next = dropRule(out, rule);
      if (next === null) return null;
      out = next;
    } while (hasRule(out, rule));
  return dropEmptyList(out);
}

function hasRule(front: string, rule: string): boolean {
  const seq = pairOf(front, "allowed_commands")?.value;
  return (
    yaml.isSeq(seq) &&
    seq.items.some((i) => yaml.isScalar(i) && i.value === rule)
  );
}

export function setModel(front: string, to: string | null): string | null {
  const pair = pairOf(front, "subagent_model");
  const key = rangeOf(pair?.key);
  const value = rangeOf(pair?.value);
  if (!key || !value) {
    if (to === null) return front;
    return `${front}\n${yaml.stringify({ subagent_model: to }).trimEnd()}`;
  }
  return to === null
    ? dropLine(front, key[0], value[1])
    : splice(front, value[0], value[1], yaml.stringify(to).trimEnd());
}
