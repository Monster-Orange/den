import { execFile } from "child_process";

export interface BranchPr {
  url: string;
  state: string;
  headRefOid?: string;
}

export type BranchPrLookup = (
  branch: string,
  o: { cwd: string },
) => Promise<BranchPr | null>;

export function ghBranchPr(env: NodeJS.ProcessEnv): BranchPrLookup {
  return (branch, o) =>
    new Promise((res, rej) => {
      execFile(
        "gh",
        [
          "pr",
          "list",
          "--head",
          branch,
          "--state",
          "all",
          "--limit",
          "20",
          "--json",
          "url,state,headRefOid,isCrossRepository",
        ],
        { cwd: o.cwd, env, timeout: 15_000, maxBuffer: 256 * 1024 },
        (e, stdout) => {
          if (e) return rej(e);
          try {
            const all = (
              JSON.parse(String(stdout)) as (BranchPr & {
                isCrossRepository?: boolean;
              })[]
            ).filter((p) => !p.isCrossRepository);
            const pr = all.find((p) => p.state === "OPEN") ?? all[0];
            res(
              pr
                ? { url: pr.url, state: pr.state, headRefOid: pr.headRefOid }
                : null,
            );
          } catch (err) {
            rej(err);
          }
        },
      );
    });
}
