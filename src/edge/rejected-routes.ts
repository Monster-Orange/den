import * as fs from "fs";
import * as path from "path";
import { assertNotAdopted } from "./adopted-guard.js";
import { routeFileProblem } from "./route-file.js";

export const REJECTED_DIR = "rejected";

export interface SetAside {
  file: string;
  code: string;
}

export function setAsideRejectedRoutes(stateDir: string): SetAside[] {
  assertNotAdopted(stateDir);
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

export function listRejectedRoutes(stateDir: string): SetAside[] {
  const dir = path.join(stateDir, REJECTED_DIR);
  let names: string[];
  try {
    names = fs.readdirSync(dir).sort();
  } catch {
    return [];
  }
  return names.map((file) => {
    try {
      const p = routeFileProblem(
        fs.readFileSync(path.join(dir, file), "utf-8"),
      );
      return {
        file,
        code: p ? `stack_routes.${p.code}` : "stack_routes.rejected",
      };
    } catch {
      return { file, code: "stack_routes.unreadable" };
    }
  });
}

export function setAsideBeforeWrite(
  stateDir: string,
  stack: string,
  ownFile: string,
): void {
  const set = setAsideRejectedRoutes(stateDir);
  const line = setAsideLine(set);
  if (line) process.stderr.write(line + "\n");
  const own = set.find((s) => s.file === ownFile);
  if (own)
    throw new Error(
      `stack ${stack}: its route file in the edge was one the edge would reject, so it was set aside in ${REJECTED_DIR}/ (${own.code}). Run stack up again.`,
    );
}

export function clearRejected(stateDir: string, file: string): void {
  fs.rmSync(path.join(stateDir, REJECTED_DIR, file), { force: true });
}
