import * as fs from "fs";
import * as path from "path";

export function browserRoots(publicDir: string): string[] {
  const src = path.join(publicDir, "..", "..", "..");
  const domains = fs
    .readdirSync(src, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== "ui")
    .map((d) => path.join(src, d.name, "ui"))
    .filter((d) => fs.existsSync(d) && fs.statSync(d).isDirectory())
    .sort();
  return [publicDir, ...domains];
}

export function browserEntries(publicDir: string): string[] {
  const [, ...domains] = browserRoots(publicDir);
  return [
    ...fs.readdirSync(publicDir),
    ...domains.flatMap((d) =>
      fs.readdirSync(d).map((f) => path.relative(publicDir, path.join(d, f))),
    ),
  ];
}
