import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { isClientEnv, TIMED_OUT, type Docker } from "./docker.js";
import type { Running } from "./inspect.js";
import { sha256Of, type PlannedFile } from "./plan.js";

export const REHEARSAL_LABEL = "den.rehearsal";
export const HOME_LABEL = "den.rehearsal.home";

export interface StepResult {
  step: string;
  ok: boolean;
  code?: string;
  exit?: number;
  sqlstate?: string;
}

export class StepFailed extends Error {
  constructor(readonly detail: Omit<StepResult, "step" | "ok">) {
    super(detail.code);
  }
}

export const homeOf = (stateDir: string) =>
  createHash("sha256")
    .update(path.resolve(stateDir))
    .digest("hex")
    .slice(0, 16);

export interface ScratchOptions {
  docker: Docker;
  stateDir: string;
  id: string;
  work: string;
  repoPath: string;
  minutes: number;
  pollMs?: number;
}

function scratchDatabase(call: Docker, must: Docker, container: string) {
  const user = { name: "postgres", database: "postgres" };
  const sql = async (file: string) => {
    const head = Buffer.alloc(5);
    const fd = fs.openSync(file, "r");
    fs.readSync(fd, head, 0, 5, 0);
    fs.closeSync(fd);
    const archive = head.toString() === "PGDMP";
    const r = await call(
      [
        "exec",
        "-i",
        container,
        ...(archive
          ? ["pg_restore", "--exit-on-error", "--no-owner", "--no-privileges"]
          : [
              "psql",
              "-q",
              "-v",
              "ON_ERROR_STOP=1",
              "-v",
              "VERBOSITY=sqlstate",
            ]),
        "-U",
        user.name,
        "-d",
        user.database,
      ],
      { stdinFile: file },
    );
    if (r.code !== 0) {
      const sqlstate = /ERROR:\s+([0-9A-Z]{5})\b/.exec(r.err)?.[1];
      throw new StepFailed({
        code: "sql_failed",
        exit: r.code,
        ...(sqlstate ? { sqlstate } : {}),
      });
    }
  };
  const schema = async () =>
    (
      await must([
        "exec",
        container,
        "pg_dump",
        "-s",
        "-U",
        user.name,
        user.database,
      ])
    ).out
      .split("\n")
      .filter((l) => !/^\\(un)?restrict /.test(l) && !l.startsWith("--"))
      .join("\n");

  return { sql, schema, user };
}

export function scratchCopy(o: ScratchOptions) {
  const { id, work } = o;
  const d = o;
  const name = (part: string) => `den-rehearsal-${id}-${part}`;
  const labels = [
    `${REHEARSAL_LABEL}=${id}`,
    `${HOME_LABEL}=${homeOf(o.stateDir)}`,
    `com.docker.compose.project=den-rehearsal-${id}`,
    "com.docker.compose.service=rehearsal",
    "den.owner=",
    "traefik.enable=false",
  ].flatMap((l) => ["--label", l]);
  const deadline = Date.now() + o.minutes * 60_000;

  const call: Docker = async (args, o = {}) => {
    const left = deadline - Date.now();
    if (left <= 0) throw new StepFailed({ code: "time_limit" });
    const r = await d.docker(args, { ...o, timeoutMs: left });
    if (r.code === TIMED_OUT) throw new StepFailed({ code: "time_limit" });
    return r;
  };
  const must: Docker = async (args, o) => {
    const r = await call(args, o);
    if (r.code !== 0)
      throw new StepFailed({ code: "command_failed", exit: r.code });
    return r;
  };
  const wait = async (
    check: () => Promise<boolean>,
    code: string,
  ): Promise<void> => {
    while (!(await check())) {
      if (Date.now() >= deadline) throw new StepFailed({ code });
      await new Promise((r) => setTimeout(r, d.pollMs ?? 1000));
    }
  };

  const start = async (
    part: string,
    from: string,
    c: Running,
    extra: string[],
  ) => {
    const env: Record<string, string> = {};
    const flags: string[] = [];
    for (const [k, v] of Object.entries(c.env)) {
      if (isClientEnv(k)) flags.push("-e", `${k}=${v}`);
      else {
        flags.push("-e", k);
        env[k] = v;
      }
    }
    const [entry, ...rest] = c.entrypoint;
    await must(
      [
        "run",
        "-d",
        "--name",
        name(part),
        "--network",
        name("net"),
        ...c.aliases.flatMap((a) => ["--network-alias", a]),
        ...labels,
        ...c.volumes.flatMap((v) => ["--tmpfs", v]),
        ...(c.user ? ["--user", c.user] : []),
        ...(c.workdir ? ["--workdir", c.workdir] : []),
        ...(entry ? ["--entrypoint", entry] : []),
        ...extra,
        ...flags,
        from,
        ...rest,
        ...c.cmd,
      ],
      { env },
    );
  };

  const copy = async (file: PlannedFile, at: number): Promise<string> => {
    const to = path.join(work, `${at}-${path.basename(file.path)}`);
    await fs.promises.copyFile(path.join(o.repoPath, file.path), to);
    if ((await sha256Of(to)) !== file.sha256)
      throw new StepFailed({ code: "file_changed" });
    return to;
  };

  const database = scratchDatabase(call, must, name("db"));

  return { id, name, labels, call, must, wait, start, copy, ...database };
}
