import { spawnSync } from "child_process";
import type { ResolvedProject, StackConfig, StackDatabase } from "./types.js";

export type DatabaseStopCode =
  | "db_stamp_unknown"
  | "db_stamp_unreadable"
  | "db_revisions_unreadable";

export class DatabaseStop extends Error {
  constructor(
    readonly code: DatabaseStopCode,
    message: string,
  ) {
    super(message);
  }
}

export interface DatabaseCheck {
  stack: StackConfig;
  resolved: ResolvedProject;
  container: (service: string) => string;
  compose: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  build?: boolean;
  say: (line: string) => void;
}

const STAMP_TRIES = 15;

function sh(c: DatabaseCheck, cmd: string, args: string[]) {
  const r = spawnSync(cmd, args, {
    cwd: c.cwd,
    env: c.env,
    encoding: "utf-8",
  });
  return { code: r.status ?? 1, out: String(r.stdout ?? "") };
}

const lines = (out: string): string[] =>
  out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

function branches(c: DatabaseCheck): { current: string; isDefault: boolean } {
  const head = sh(c, "git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  const current = head.code === 0 ? head.out.trim() : "";
  const origin = sh(c, "git", [
    "symbolic-ref",
    "--short",
    "refs/remotes/origin/HEAD",
  ]);
  const main =
    origin.code === 0 ? origin.out.trim().replace(/^origin\//, "") : "";
  const isDefault =
    !current || (main ? current === main : /^(main|master)$/.test(current));
  return { current, isDefault };
}

function startToRead(c: DatabaseCheck, service: string): () => void {
  const was = sh(c, "docker", [
    "inspect",
    "-f",
    "{{.State.Running}}",
    c.container(service),
  ]);
  if (was.code === 0 && was.out.trim() === "true") return () => undefined;
  const flags = ["up", "-d", "--wait", "--no-deps", "--no-recreate", service];
  sh(c, "docker", [...c.compose, ...flags]);
  const undo = was.code === 0 ? ["stop"] : ["rm", "-f", "-s"];
  return () => void sh(c, "docker", [...c.compose, ...undo, service]);
}

function readStamp(
  c: DatabaseCheck,
  db: StackDatabase,
  tries: number,
): string[] | null {
  for (let i = 1; ; i++) {
    const r = sh(c, "docker", [
      ...c.compose,
      "exec",
      "-T",
      db.service,
      ...db.stamp,
    ]);
    if (r.code === 0) return lines(r.out);
    if (i >= tries) return null;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
}

function revisions(
  c: DatabaseCheck,
  from: StackDatabase["known"],
): string[] | null {
  const [entry, ...args] = from.run;
  const flags = ["run", "--rm", "--no-deps", "-T", "--entrypoint", entry];
  const r = sh(c, "docker", [...c.compose, ...flags, from.service, ...args]);
  const found = lines(r.out);
  return r.code === 0 && found.length ? found : null;
}

function judge(c: DatabaseCheck, db: StackDatabase, started: boolean): void {
  const { current, isDefault } = branches(c);
  const name = c.stack.name;
  const stop = (code: DatabaseStopCode, what: string): never => {
    throw new DatabaseStop(
      code,
      `stack ${name}: not started on branch ${current || "(unknown)"}: ${what}`,
    );
  };
  const stamp = readStamp(c, db, started ? STAMP_TRIES : 1);
  if (!stamp)
    stop(
      "db_stamp_unreadable",
      `the database's stamp can't be read (compose.database.stamp in ${db.service}).`,
    );
  if (!stamp!.length) return;
  if (c.build) sh(c, "docker", [...c.compose, "build", db.known.service]);
  const known = revisions(c, db.known);
  if (!known)
    stop(
      "db_revisions_unreadable",
      "this checkout's revisions can't be listed (compose.database.known).",
    );
  const strange = stamp!.filter((r) => !known!.includes(r));
  if (strange.length)
    stop(
      "db_stamp_unknown",
      `the database is at revision ${strange.join(", ")}, which this branch doesn't have. ` +
        "Check out the branch that has it, repair the database with `stack exec`, or give the project its own stack_namespace (an empty database; stop this one first).",
    );
  if (isDefault) return;
  const heads = revisions(c, db.heads);
  if (heads && heads.every((r) => stamp!.includes(r))) return;
  c.say(
    `stack ${name}: branch ${current} will change the stack's own database (it has migrations the database doesn't).`,
  );
}

export function checkBranchDatabase(c: DatabaseCheck): void {
  const db = c.stack.database;
  if (!db) {
    if (!Object.keys(c.resolved.volumes ?? {}).length) return;
    const { current, isDefault } = branches(c);
    if (!isDefault)
      c.say(
        `stack ${c.stack.name}: branch ${current} uses the stack's own volumes, and no compose.database check is set. ` +
          "A running app that reloads on a branch switch isn't checked either.",
      );
    return;
  }
  const running = sh(c, "docker", [
    "inspect",
    "-f",
    "{{.State.Running}}",
    c.container(db.service),
  ]);
  const started = running.out.trim() !== "true";
  const putBack = startToRead(c, db.service);
  try {
    judge(c, db, started);
  } catch (e) {
    putBack();
    throw e;
  }
}

export function assertStackDatabaseConfig(
  raw: unknown,
  where: string,
): StackDatabase | undefined {
  if (raw === undefined || raw === null) return undefined;
  const d = raw as Partial<StackDatabase>;
  const argv = (v: unknown): boolean =>
    Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string");
  const listing = (v: StackDatabase["known"] | undefined): boolean =>
    typeof v?.service === "string" && argv(v.run);
  if (
    typeof d.service !== "string" ||
    !argv(d.stamp) ||
    !listing(d.known) ||
    !listing(d.heads)
  )
    throw new Error(
      `${where}: needs service, stamp: [cmd, ...], known: {service, run} and heads: {service, run}`,
    );
  return d as StackDatabase;
}
