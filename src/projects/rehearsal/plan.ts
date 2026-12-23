import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { isWithin } from "../manifest/contained-read.js";
import type { Docker } from "./docker.js";
import { runningService, type RehearsalTarget } from "./inspect.js";

export type { RehearsalTarget } from "./inspect.js";

export const DEFAULT_MINUTES = 15;
export const MAX_MINUTES = 30;
const MAX_SQL_FILES = 20;

export interface RehearsalInput {
  dump: string;
  apply: string[];
  undo: string[];
  timeoutMinutes?: number;
}

export interface PlannedFile {
  path: string;
  sha256: string;
  bytes: number;
}

export interface RehearsalPlan {
  target: RehearsalTarget;
  dump: PlannedFile;
  apply: PlannedFile[];
  undo: PlannedFile[];
  appImage: string;
  dbImage: string;
  dbImageName: string;
  health: string;
  minutes: number;
}

export type Planned<T> =
  | { ok: true; plan: T }
  | { ok: false; code: string; detail: string };

export const refuse = (code: string, detail: string) =>
  ({ ok: false, code, detail }) as const;

export async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

function inside(
  repo: string,
  written: string,
): { real: string } | { code: string } {
  const full = path.resolve(repo, written);
  let real: string;
  try {
    real = fs.realpathSync(full);
  } catch {
    return {
      code: isWithin(full, repo) ? "file_missing" : "outside_project",
    };
  }
  return isWithin(real, repo) ? { real } : { code: "outside_project" };
}

export async function planRehearsal(
  target: RehearsalTarget,
  input: RehearsalInput,
  docker: Docker,
): Promise<Planned<RehearsalPlan>> {
  const repo = fs.realpathSync(target.repoPath);
  if (!target.build)
    return refuse("no_build", `${target.service} is not built from a folder`);
  for (const p of [target.build.context, target.build.dockerfile]) {
    const at = inside(repo, p);
    if ("code" in at) return refuse(at.code, `the build's ${p}`);
  }
  const names = [input.dump, ...input.apply, ...input.undo];
  if (!input.apply.length || !input.undo.length)
    return refuse("no_sql", "apply and undo each need at least one file");
  if (names.length > MAX_SQL_FILES)
    return refuse("too_many_files", `at most ${MAX_SQL_FILES} files`);
  const files: PlannedFile[] = [];
  for (const name of names) {
    const at = inside(repo, name);
    if ("code" in at) return refuse(at.code, name);
    const stat = fs.statSync(at.real);
    if (!stat.isFile()) return refuse("file_missing", name);
    files.push({
      path: path.relative(repo, at.real),
      sha256: await sha256Of(at.real),
      bytes: stat.size,
    });
  }
  const app = await runningService(
    docker,
    target.composeProject,
    target.service,
  );
  if (!app) return refuse("not_running", target.service);
  if (!app.health)
    return refuse("no_health_check", `${target.service} has no health check`);
  const db = await runningService(
    docker,
    target.composeProject,
    target.database,
  );
  if (!db) return refuse("not_running", target.database);
  const settings = [...Object.values(app.env), ...Object.values(db.env)];
  const [dump, ...sql] = files;
  return {
    ok: true,
    plan: {
      target: { ...target, repoPath: repo },
      dump: dump!,
      apply: sql.slice(0, input.apply.length),
      undo: sql.slice(input.apply.length),
      appImage: app.image,
      dbImage: db.image,
      dbImageName: db.imageName,
      health: settings
        .filter((v) => v.length >= 6)
        .reduce((text, v) => text.split(v).join("•••"), app.health),
      minutes: Math.min(
        MAX_MINUTES,
        Math.max(1, input.timeoutMinutes ?? DEFAULT_MINUTES),
      ),
    },
  };
}
