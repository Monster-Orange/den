import {
  agentSandboxPolicy,
  realPath,
  sandboxReadsFile,
} from "../shared/agents/sandbox.js";
import { agentSandboxInput, signingKeyRefusedDirs } from "./deps-cli.js";

export function agentReadPath(
  o: {
    stateDir: string;
    distRoot: string;
    env: NodeJS.ProcessEnv;
    agentId: string;
  },
  file: string,
): string | null {
  try {
    const i = agentSandboxInput(o);
    const policy = agentSandboxPolicy({
      ...i,
      deniedDirs: [
        ...(i.deniedDirs ?? []),
        ...signingKeyRefusedDirs(o.stateDir, o.distRoot, o.env),
      ],
    });
    return sandboxReadsFile(file, policy) ? realPath(file) : null;
  } catch {
    return null;
  }
}
