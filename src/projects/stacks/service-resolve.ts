import type { ResolvedService } from "../../shared/types/index.js";
import { spawnStreaming } from "../../shared/process/spawn-streaming.js";
import { stackCommandLine } from "./manifest-commands.js";
import { findStackTarget } from "./targets.js";

export function resolveStackService(
  address: string,
  workspace: string,
): ResolvedService | null {
  const t = findStackTarget(address, workspace);
  if (!t) return null;
  return {
    address,
    repoName: t.stack.name,
    subsystem: t.stack.service ?? t.stack.name,
    repoPath: t.repoPath,
    branch: null,
    mode: "dev-managed",
    stack: t.stack,
  };
}

export function runStackCommand(
  stack: NonNullable<ResolvedService["stack"]>,
  o: {
    command: string;
    workspace: string;
    env: NodeJS.ProcessEnv;
    onLine: (line: string) => void;
    onClose: (exitCode: number) => void;
  },
) {
  const proc = spawnStreaming(
    stackCommandLine(o.command, stack.name, o.workspace, stack.service),
    [],
    o.env,
    o.onLine,
    o.onClose,
  );
  return { proc, detachable: false, interactive: false };
}
