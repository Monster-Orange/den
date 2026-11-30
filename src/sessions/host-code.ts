import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { getEngineRoot } from "../shared/paths.js";

export const HOST_ENTRY = "src/sessions/host.ts";

const IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']+)["']/g;

function sourceOf(dir: string, spec: string): string {
  const p = path.resolve(dir, spec);
  if (p.endsWith(".js")) {
    const ts = p.slice(0, -3) + ".ts";
    if (fs.existsSync(ts)) return ts;
  }
  return p;
}

export function hostCodeFiles(root: string = getEngineRoot()): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  const walk = (abs: string): void => {
    if (seen.has(abs)) return;
    seen.add(abs);
    order.push(abs);
    let src: string;
    try {
      src = fs.readFileSync(abs, "utf-8");
    } catch {
      return;
    }
    for (const m of src.matchAll(IMPORT))
      walk(sourceOf(path.dirname(abs), m[1]));
  };
  walk(path.join(root, HOST_ENTRY));
  return order.map((f) => path.relative(root, f).split(path.sep).join("/"));
}

export function hostCodeId(root: string = getEngineRoot()): string | null {
  try {
    if (!fs.existsSync(path.join(root, HOST_ENTRY))) return null;
    const h = createHash("sha256");
    for (const rel of [...hostCodeFiles(root)].sort()) {
      let id = "missing";
      try {
        id = createHash("sha256")
          .update(fs.readFileSync(path.join(root, rel)))
          .digest("hex");
      } catch {
        /* empty */
      }
      h.update(`${rel}\0${id}\n`);
    }
    return `sha256:${h.digest("hex")}`;
  } catch {
    return null;
  }
}
