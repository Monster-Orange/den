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
  catalogLinked: string[];
  catalogGaps: string[];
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
    : { files: {}, catalogLinked: [], catalogGaps: [] };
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

  it("catalog: every key that names a place is declared linked or a known gap, and a fixed gap moves to linked", () => {
    const base = load();
    const keys = placeKeys();
    const declared = new Set([...base.catalogLinked, ...base.catalogGaps]);
    if (process.env.UPDATE_PLACE_BASELINE === "1") return;
    expect(keys.filter((k) => !declared.has(k))).toEqual([]);
    expect(
      base.catalogLinked.filter((k) => base.catalogGaps.includes(k)),
    ).toEqual([]);
  });
});
