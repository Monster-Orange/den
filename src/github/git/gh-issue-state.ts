import { execFile } from "child_process";

export type IssueStateLookup = (
  issue: number,
  o: { cwd: string },
) => Promise<string>;

export function ghIssueState(env: NodeJS.ProcessEnv): IssueStateLookup {
  return (issue, o) =>
    new Promise((res, rej) => {
      execFile(
        "gh",
        ["issue", "view", String(issue), "--json", "state"],
        { cwd: o.cwd, env, timeout: 15_000, maxBuffer: 64 * 1024 },
        (e, stdout) => {
          if (e) return rej(e);
          try {
            const got = JSON.parse(String(stdout)) as { state?: unknown };
            if (typeof got.state !== "string") throw new Error("no state");
            res(got.state.toUpperCase());
          } catch (err) {
            rej(err);
          }
        },
      );
    });
}
