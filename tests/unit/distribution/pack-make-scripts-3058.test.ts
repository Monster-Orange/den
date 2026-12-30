import { beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

const ENGINE = path.resolve(__dirname, "../../..");
let packed = new Set<string>();

beforeAll(() => {
  const out = execFileSync(
    "npm",
    ["pack", "--dry-run", "--json", "--ignore-scripts"],
    {
      timeout: 300_000,
      killSignal: "SIGKILL",
      cwd: ENGINE,
      encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const [info] = JSON.parse(out.slice(out.indexOf("["))) as {
    files: { path: string }[];
  }[];
  packed = new Set(info.files.map((f) => f.path));
}, 120_000);

const inPack = (p: string) =>
  packed.has(p) || [...packed].some((f) => f.startsWith(`${p}/`));

function engineRefs(): Map<string, string> {
  const refs = new Map<string, string>();
  const dir = path.join(ENGINE, "make");
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".mk")))
    for (const m of fs
      .readFileSync(path.join(dir, f), "utf-8")
      .matchAll(/\$\(DEN_ENGINE\)\/([\w./-]*[\w-])/g))
      if (!m[1]!.includes("node_modules") && !m[1]!.endsWith("-"))
        refs.set(m[1]!, `make/${f}`);
  return refs;
}

function chainOf(start: string): string[] {
  const seen = new Set<string>();
  const walk = (rel: string) => {
    if (seen.has(rel) || !/\.(ts|js|mjs|cjs)$/.test(rel)) return;
    const abs = path.join(ENGINE, rel);
    if (!fs.existsSync(abs)) return;
    seen.add(rel);
    const text = fs.readFileSync(abs, "utf-8");
    for (const m of text.matchAll(
      /(?:from\s+|import\(\s*|require\(\s*)["'](\.[^"']+)["']/g,
    )) {
      const base = path.posix.join(path.posix.dirname(rel), m[1]!);
      for (const c of [base, base.replace(/\.js$/, ".ts"), `${base}.ts`])
        if (
          fs.existsSync(path.join(ENGINE, c)) &&
          fs.statSync(path.join(ENGINE, c)).isFile()
        ) {
          walk(c);
          break;
        }
    }
  };
  walk(start);
  return [...seen];
}

describe("the npm package carries what the make targets run (issue 3058)", () => {
  it("every $(DEN_ENGINE)/<path> a make file names is in the tarball", () => {
    const missing = [...engineRefs()]
      .filter(([p]) => !inPack(p))
      .map(([p, from]) => `${p} (named in ${from})`);
    expect(missing).toEqual([]);
  });

  it("everything those scripts import is in the tarball too", () => {
    const missing = new Set<string>();
    for (const [p, from] of engineRefs())
      for (const f of chainOf(p))
        if (!inPack(f))
          missing.add(`${f} (imported from ${p}, named in ${from})`);
    expect([...missing]).toEqual([]);
  });
});
