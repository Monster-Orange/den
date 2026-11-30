import * as fs from "fs";
import * as path from "path";

const REEXPORT = /^export (\*|(?:type )?\{[^}]*\}) from "([^"]+)";$/;
const NOT_DOMAINS = new Set(["ui", "shared", "pillars", "scripts"]);

export function shimTarget(file: string): string | null {
  const lines = fs
    .readFileSync(file, "utf-8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const m = lines.map((l) => REEXPORT.exec(l));
  if (!m.length || m.some((x) => !x)) return null;
  if (new Set(m.map((x) => x![2])).size !== 1) return null;
  const to = path.resolve(path.dirname(file), m[0]![2]!);
  return to.endsWith(".js") && !fs.existsSync(to)
    ? to.replace(/\.js$/, ".ts")
    : to;
}

export function realFile(file: string): string {
  const seen = new Set<string>();
  let f = path.resolve(file);
  for (let to = shimTarget(f); to && !seen.has(to); to = shimTarget(f)) {
    seen.add(f);
    f = to;
  }
  return f;
}

function listed(dir: string, deep: boolean): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return deep ? listed(p, deep) : [];
    return [p];
  });
}

export function domainDirs(root = process.cwd()): string[] {
  const src = path.join(root, "src");
  return fs
    .readdirSync(src, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !NOT_DOMAINS.has(e.name))
    .map((e) => path.join(src, e.name))
    .sort();
}

export interface SourceScan {
  match: RegExp;
  deep?: boolean;
  domains?: boolean;
  root?: string;
}

export function sourceFiles(dir: string, o: SourceScan): string[] {
  const out = new Set<string>();
  for (const f of listed(dir, o.deep ?? false))
    if (o.match.test(f)) out.add(realFile(f));
  if (o.domains)
    for (const d of domainDirs(o.root))
      for (const f of listed(d, true))
        if (o.match.test(f) && !shimTarget(f)) out.add(f);
  return [...out].sort();
}
