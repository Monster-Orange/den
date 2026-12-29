import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";

export const RUN_MARK = "DEN_WORKTREE_RUN";
const GRACE_MS = 5_000;
const POLL_MS = 200;

type Env = { pid: number; env: string[] };

async function environments(): Promise<Env[]> {
  if (process.platform === "linux") {
    const names = await fs.promises.readdir("/proc");
    const read = names.map(async (name): Promise<Env[]> => {
      try {
        const env = await fs.promises.readFile(
          `/proc/${name}/environ`,
          "utf-8",
        );
        return [{ pid: Number(name), env: env.split("\0") }];
      } catch {
        return [];
      }
    });
    return (await Promise.all(read)).flat();
  }
  const { stdout } = await promisify(execFile)(
    "/bin/ps",
    ["-axwwE", "-o", "pid=,command="],
    { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 },
  );
  return stdout.split("\n").map((line) => {
    const env = line.trim().split(" ");
    return { pid: Number(env[0]), env };
  });
}

const marked = async (id: string): Promise<number[]> =>
  (await environments())
    .filter((p) => p.pid > 1 && p.pid !== process.pid)
    .filter((p) => p.env.includes(`${RUN_MARK}=${id}`))
    .map((p) => p.pid);

const signal = (pid: number, name: NodeJS.Signals): void => {
  try {
    process.kill(pid, name);
  } catch {
    return;
  }
};

export async function stopMarked(id: string): Promise<number[]> {
  for (const name of ["SIGTERM", "SIGKILL"] as const) {
    let left = await marked(id);
    for (const pid of left) signal(pid, name);
    for (let waited = 0; left.length && waited < GRACE_MS; waited += POLL_MS) {
      await new Promise((done) => setTimeout(done, POLL_MS));
      left = await marked(id);
    }
    if (!left.length) return [];
  }
  return marked(id);
}
