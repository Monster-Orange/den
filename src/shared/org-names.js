import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function userNamesFile(env = process.env) {
  const base =
    env.XDG_CONFIG_HOME || (env.HOME ? join(env.HOME, ".config") : "");
  return base ? join(base, "den-dev", "org-names.txt") : "";
}

export function orgPatterns(env = process.env) {
  const own = userNamesFile(env);
  const file = env.DEN_ORG_NAMES_FILE || (own && existsSync(own) ? own : "");
  const raw = env.DEN_ORG_NAMES ?? (file ? readFileSync(file, "utf-8") : "");
  const patterns = [];
  raw.split("\n").forEach((line, i) => {
    const l = line.trim();
    if (!l || l.startsWith("#")) return;
    try {
      patterns.push(new RegExp(l, "i"));
    } catch {
      throw new Error(`line ${i + 1} of the names list is not a valid pattern`);
    }
  });
  return patterns;
}

export function orgMask(text, patterns) {
  return String(text ?? "")
    .split("\n")
    .map((line) => {
      let out = line;
      for (const p of patterns)
        out = out.replace(new RegExp(p.source, "gi"), "<listed>");
      return orgHitsWide(out, patterns).length ? "<listed>" : out;
    })
    .join("\n");
}

export function orgHits(text, patterns) {
  const hits = [];
  patterns.forEach((p, i) => {
    if (p.test(text)) hits.push({ index: i + 1, term: p.source });
  });
  return hits;
}

export function orgHitsWide(text, patterns, allowed = []) {
  const join = (s) => s.replace(/(?<=\p{L})[\s_-]+(?=\p{L})/gu, "");
  let joined = join(text);
  for (const a of allowed)
    joined = joined.replace(
      new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
      " ",
    );
  const hits = [];
  patterns.forEach((p, i) => {
    if (p.test(text) || p.test(joined))
      hits.push({ index: i + 1, term: p.source });
  });
  return hits;
}

export function orgHitsByLine(texts, patterns, repo) {
  const allowed = repo ? [repo.replace(/[\s_-]+/g, "").toLowerCase()] : [];
  const hits = [];
  for (const { field, text } of texts)
    String(text ?? "")
      .split("\n")
      .forEach((line, i) => {
        for (const { index } of orgHitsWide(line, patterns, allowed))
          hits.push({ field, line: i + 1, index });
      });
  return hits;
}
