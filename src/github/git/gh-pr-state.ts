import { execFile } from "child_process";

export function ghPrState(env: NodeJS.ProcessEnv) {
  return (ref: string, o: { repo?: string; cwd: string }) =>
    new Promise<{ state: string; number?: number }>((res, rej) => {
      const args = [
        "pr",
        "view",
        ...(ref ? [ref] : []),
        ...(o.repo ? ["-R", o.repo] : []),
        "--json",
        "number,state",
      ];
      execFile(
        "gh",
        args,
        { cwd: o.cwd, env, timeout: 15_000, maxBuffer: 64 * 1024 },
        (e, stdout) => {
          if (e) return rej(e);
          try {
            const o = JSON.parse(String(stdout)) as Record<string, unknown>;
            if (typeof o.state !== "string") throw new Error("no state");
            res({
              state: o.state,
              ...(typeof o.number === "number" ? { number: o.number } : {}),
            });
          } catch (err) {
            rej(err);
          }
        },
      );
    });
}
