import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

const ROOT = path.join(__dirname, "../../..");

interface Entry {
  path: string;
  consumer: string;
  kind: "import" | "read";
  names: string[];
  shimOf?: string;
  until: string;
}

const list = JSON.parse(
  fs.readFileSync(path.join(ROOT, "consumers.json"), "utf8"),
) as { consumers: Record<string, string>; paths: Entry[] };

const shims = (
  JSON.parse(
    fs.readFileSync(path.join(ROOT, "scripts", "shims.json"), "utf8"),
  ) as { shims: string[] }
).shims;

const read = (rel: string): string | null => {
  const abs = path.join(ROOT, rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
};

const target = (from: string, spec: string): string =>
  path.posix
    .normalize(path.posix.join(path.posix.dirname(from), spec))
    .replace(/\.js$/, ".ts");

function exports(rel: string, name: string, seen = new Set<string>()): boolean {
  if (seen.has(rel)) return false;
  seen.add(rel);
  const text = read(rel);
  if (text === null) return false;
  const own = new RegExp(
    `export\\s+(async\\s+)?(function\\*?|const|let|class)\\s+${name}\\b|export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`,
  );
  if (own.test(text)) return true;
  for (const m of text.matchAll(/export\s*\*\s*from\s*["']([^"']+)["']/g))
    if (exports(target(rel, m[1]), name, seen)) return true;
  return false;
}

describe("issue 2218: the Den paths outside tools use stay where they are", () => {
  it("each listed path exists", () => {
    const missing = list.paths
      .map((e) => e.path)
      .filter((p) => read(p) === null);
    expect(missing).toEqual([]);
  });

  it("each listed path still exports the names its consumer imports", () => {
    const lost = list.paths.flatMap((e) =>
      e.names.filter((n) => !exports(e.path, n)).map((n) => `${e.path} ${n}`),
    );
    expect(lost).toEqual([]);
  });

  it("each entry names a known consumer, a kind, and the issue that replaces it", () => {
    for (const e of list.paths) {
      expect([e.path, e.consumer in list.consumers]).toEqual([e.path, true]);
      expect([e.path, ["import", "read"].includes(e.kind)]).toEqual([
        e.path,
        true,
      ]);
      expect([e.path, /^#\d+$/.test(e.until)]).toEqual([e.path, true]);
    }
    const paths = list.paths.map((e) => e.path);
    expect(paths.length).toBe(new Set(paths).size);
  });

  it("an old path kept for a consumer is a listed shim of its new home", () => {
    for (const e of list.paths.filter((x) => x.shimOf)) {
      expect([e.path, shims.includes(e.path)]).toEqual([e.path, true]);
      const src = read(e.path) ?? "";
      const m = /^export\s*\*/.test(src.trim())
        ? /\*\s*from\s*["']([^"']+)["']/.exec(src)
        : null;
      expect([e.path, m ? target(e.path, m[1]) : null]).toEqual([
        e.path,
        e.shimOf,
      ]);
    }
  });

  it("the package ships the list, so an outside tool's own test can read it", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
    ) as { files: string[] };
    expect(pkg.files).toContain("consumers.json");
  });
});
