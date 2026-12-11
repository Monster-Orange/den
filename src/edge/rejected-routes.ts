import * as fs from "fs";
import * as path from "path";
import { routeFileProblem } from "./route-file.js";

export const REJECTED_DIR = "rejected";

export interface SetAside {
  file: string;
  code: string;
}

export function setAsideRejectedRoutes(stateDir: string): SetAside[] {
  const dyn = path.join(stateDir, "dynamic");
  let names: string[];
  try {
    names = fs
      .readdirSync(dyn)
      .filter((f) => /^stack-.*\.ya?ml$/.test(f))
      .sort();
  } catch {
    return [];
  }
  const out: SetAside[] = [];
  for (const file of names) {
    let code: string | null = null;
    try {
      const problem = routeFileProblem(
        fs.readFileSync(path.join(dyn, file), "utf-8"),
      );
      if (problem) code = `stack_routes.${problem.code}`;
    } catch {
      code = "stack_routes.unreadable";
    }
    if (!code) continue;
    const to = path.join(stateDir, REJECTED_DIR);
    fs.mkdirSync(to, { recursive: true });
    fs.renameSync(path.join(dyn, file), path.join(to, file));
    out.push({ file, code });
  }
  return out;
}

export function setAsideLine(set: SetAside[]): string {
  return set
    .map(
      (s) =>
        `route file ${s.file} set aside in ${REJECTED_DIR}/, the edge would reject it and drop every route (${s.code})`,
    )
    .join("\n");
}
