import fs from "fs";
import path from "path";

export const readFolder = (dir: string): fs.Dirent[] =>
  fs.readdirSync(dir, { withFileTypes: true });

export function listLive(root: string, read = readFolder): string[] {
  const out: string[] = [];
  const entries = (dir: string): fs.Dirent[] => {
    try {
      return read(dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
  };
  const walk = (rel: string): void => {
    for (const e of entries(path.join(root, rel))) {
      const at = path.join(rel, e.name);
      out.push(at);
      if (e.isDirectory()) walk(at);
    }
  };
  walk("");
  return out;
}
