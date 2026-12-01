import chalk from "chalk";
import type { AliasResolver } from "../projects/environment-manager/derivation/alias.js";
import {
  followTailSources,
  resolveTailSources,
} from "../projects/environment-manager/log-tail.js";
import type { ResolvedService } from "../shared/types/index.js";
import { resolveCwdRepo } from "../projects/invocation-target.js";

import { product } from "../shared/product.js";
export type LogsTarget =
  | { kind: "repo"; target: string }
  | { kind: "address"; target: string }
  | { kind: "unknown-repo"; arg: string }
  | { kind: "no-cwd-repo" };

export function resolveLogsTarget(
  args: string[],
  alias: AliasResolver,
  cwdRepo: () => { repo: string; root: string } | null = () =>
    resolveCwdRepo(alias),
): LogsTarget {
  const arg = args.find((a) => !a.startsWith("-"));
  if (arg) {
    if (arg.includes("/")) return { kind: "address", target: arg };
    const resolved = alias.resolve(arg);
    const repo =
      resolved && alias.knownRepos.has(resolved)
        ? resolved
        : alias.knownRepos.has(arg)
          ? arg
          : undefined;
    return repo
      ? { kind: "repo", target: repo }
      : { kind: "unknown-repo", arg };
  }
  const cwd = cwdRepo();
  return cwd ? { kind: "repo", target: cwd.repo } : { kind: "no-cwd-repo" };
}

export async function tailServiceLogs(
  resolved: ResolvedService,
  opts: { waitForSourceMs?: number } = {},
): Promise<number> {
  let candidates = resolveTailSources(resolved);
  if (candidates.length === 0 && opts.waitForSourceMs) {
    const deadline = Date.now() + opts.waitForSourceMs;
    while (candidates.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      candidates = resolveTailSources(resolved);
    }
  }
  if (candidates.length === 0) {
    console.log(
      chalk.yellow(`\n  No local log source found for ${resolved.address}.`),
    );
    console.log(
      chalk.gray(
        `  (no manifest logs.local command, no running container, and no ${product().cli}`,
      ),
    );
    console.log(
      chalk.gray(
        `  daemon log — services started outside ${product().cli} don't get one; '${product().cli} up ${resolved.repoName}' does.)\n`,
      ),
    );
    return 1;
  }

  console.log(
    chalk.gray(`\n  Tailing logs for ${resolved.address} — Ctrl-C to stop.`),
  );
  const handle = followTailSources(candidates, {
    onLine: (line) => console.log(line),
    onMeta: (line) => console.log(chalk.gray(`  ${line}`)),
  });
  const onSignal = (): void => handle.stop();
  const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
  for (const sig of signals) process.once(sig, onSignal);
  const onStdoutError = (): void => handle.stop();
  process.stdout.on("error", onStdoutError);
  const code = await handle.done;
  for (const sig of signals) process.removeListener(sig, onSignal);
  process.stdout.removeListener("error", onStdoutError);
  return code;
}
