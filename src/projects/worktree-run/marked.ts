import { execFileSync } from "node:child_process";
import fs from "node:fs";

export const RUN_MARK = "DEN_WORKTREE_RUN";
const GRACE_MS = 5_000;
const POLL_MS = 200;

function environments(): { pid: number; env: string[] }[] {
  if (process.platform === "linux")
    return fs.readdirSync("/proc").flatMap((name) => {
      try {
        const env = fs.readFileSync(`/proc/${name}/environ`, "utf-8");
        return [{ pid: Number(name), env: env.split("\0") }];
      } catch {
        return [];
      }
    });
  return execFileSync("/bin/ps", ["-axwwE", "-o", "pid=,command="], {
    encoding: "utf-8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\n")
    .map((line) => {
      const env = line.trim().split(" ");
      return { pid: Number(env[0]), env };
    });
}

const marked = (id: string): number[] =>
  environments()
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
    let left = marked(id);
    for (const pid of left) signal(pid, name);
    for (let waited = 0; left.length && waited < GRACE_MS; waited += POLL_MS) {
      await new Promise((done) => setTimeout(done, POLL_MS));
      left = marked(id);
    }
    if (!left.length) return [];
  }
  return marked(id);
}
