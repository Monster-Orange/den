import { describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../../..");
const BASELINE = path.join(ROOT, "tests/place-links-baseline.json");

const PLACE_RE =
  /(Settings ?[›>,]|in Settings\b|under Settings\b|to Settings\b|from Settings\b|open Settings\b|on the Agents page|in Project setup|in the Agents page)/;
const LINK_RE =
  /placeUrl\(|atPlace\(|PLACES\.|\/settings[#?]|\bhref\b|\blink:|\bsettings:|agentPagePath\(/;
const CATALOGS = [
  "src/ui/server/public/i18n/en.js",
  "packages/den-ui/src/strings-en.js",
];

interface Baseline {
  files: Record<string, number>;
  catalogLinked: Record<string, string>;
  catalogGaps: string[];
  catalogMentions: string[];
}

function sources(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "i18n" || e.name === "node_modules") continue;
      sources(p, out);
    } else if (/\.(ts|tsx|js)$/.test(e.name) && !/\.d\.ts$/.test(e.name))
      out.push(p);
  }
  return out;
}

function unlinkedIn(file: string): number {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  let n = 0;
  lines.forEach((l, i) => {
    if (!PLACE_RE.test(l) || /^\s*(\/\/|\*|\/\*)/.test(l)) return;
    const near = lines.slice(Math.max(0, i - 2), i + 3).join("\n");
    if (!LINK_RE.test(near)) n++;
  });
  return n;
}

function placeKeys(): string[] {
  const keys: string[] = [];
  for (const rel of CATALOGS) {
    const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    for (const m of text.matchAll(/"([\w.-]+)":\s*\n?\s*"((?:[^"\\]|\\.)*)"/g))
      if (PLACE_RE.test(m[2]!)) keys.push(m[1]!);
  }
  return [...new Set(keys)].sort();
}

function load(): Baseline {
  return fs.existsSync(BASELINE)
    ? (JSON.parse(fs.readFileSync(BASELINE, "utf8")) as Baseline)
    : { files: {}, catalogLinked: {}, catalogGaps: [], catalogMentions: [] };
}

describe("issue 3117: a message that sends a person somewhere links to that exact pane", () => {
  it("source: no new line names a place without a link, and a fixed one leaves the baseline", () => {
    const base = load();
    const now: Record<string, number> = {};
    for (const f of sources(path.join(ROOT, "src")).concat(
      sources(path.join(ROOT, "packages/den-ui/src")),
    )) {
      const n = unlinkedIn(f);
      if (n) now[path.relative(ROOT, f)] = n;
    }
    const grew = Object.entries(now).filter(
      ([f, n]) => n > (base.files[f] ?? 0),
    );
    const shrank = Object.entries(base.files).filter(
      ([f, n]) => (now[f] ?? 0) < n,
    );
    if (process.env.UPDATE_PLACE_BASELINE === "1") {
      fs.writeFileSync(
        BASELINE,
        JSON.stringify({ ...base, files: now }, null, 2) + "\n",
      );
      return;
    }
    expect(grew).toEqual([]);
    expect(shrank).toEqual([]);
  });

  it("catalog: every key that names a place is declared linked (with the file that links it), a mention, or a known gap", () => {
    const base = load();
    const keys = placeKeys();
    const declared = new Set([
      ...Object.keys(base.catalogLinked),
      ...base.catalogGaps,
      ...base.catalogMentions,
    ]);
    if (process.env.UPDATE_PLACE_BASELINE === "1") return;
    expect(keys.filter((k) => !declared.has(k))).toEqual([]);
    expect(
      Object.keys(base.catalogLinked).filter((k) =>
        base.catalogGaps.includes(k),
      ),
    ).toEqual([]);
  });

  it("catalog: a key declared linked is used in its file next to a link", () => {
    const base = load();
    const bad: string[] = [];
    for (const [key, rel] of Object.entries(base.catalogLinked)) {
      const file = path.join(ROOT, rel);
      const lines = fs.existsSync(file)
        ? fs.readFileSync(file, "utf8").split("\n")
        : [];
      const stem = key.split(".").slice(0, -1).join(".") + ".";
      const exact = lines.findIndex((l) => l.includes(key));
      const at = exact >= 0 ? exact : lines.findIndex((l) => l.includes(stem));
      const near =
        at < 0 ? "" : lines.slice(Math.max(0, at - 30), at + 31).join("\n");
      if (!LINK_RE.test(near)) bad.push(`${key} in ${rel}`);
    }
    expect(bad).toEqual([]);
  });

  it("every settings place the helper names is a real row or pane id", () => {
    const ids = new Set<string>();
    const dir = path.join(ROOT, "src/settings/ui");
    for (const f of fs.readdirSync(dir))
      if (f.endsWith(".js"))
        for (const m of fs
          // mo-lint-ok: this guard reads source text on purpose; it is the check
          .readFileSync(path.join(dir, f), "utf8")
          .matchAll(/\bid:\s*"([^"]+)"/g))
          ids.add(m[1]!);
    // mo-lint-ok: this guard reads source text on purpose; it is the check
    const src = fs.readFileSync(
      path.join(ROOT, "src/shared/place-links.ts"),
      "utf8",
    );
    const hashes = [...src.matchAll(/"\/settings#([\w.]+)"/g)].map(
      (m) => m[1]!,
    );
    expect(hashes.length).toBeGreaterThan(10);
    expect(hashes.filter((h) => !ids.has(h))).toEqual([]);
  });
});
