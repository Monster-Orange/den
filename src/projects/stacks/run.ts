import { spawnSync } from "child_process";
import { withoutAddedOp } from "../../secrets/command-op.js";

export function run(
  cmd: string,
  args: string[],
  opts: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    inherit?: boolean;
    timeout?: number;
  } = {},
) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    encoding: "utf-8",
    env: withoutAddedOp({ ...process.env, ...opts.env }),
    stdio: opts.inherit ? "inherit" : "pipe",
    timeout: opts.timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  return {
    code: r.status ?? 1,
    out: (r.stdout ?? "").trim(),
    err: (r.stderr ?? "").trim(),
  };
}
