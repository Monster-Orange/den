import { rejoinRunningStacks } from "../projects/stacks/status.js";
import { readEdgeConfig } from "./config.js";
import { edgeUp } from "./runtime.js";
import type { EdgeConfig } from "./types.js";

export async function runEdgeUp(
  opts: {
    cfg?: EdgeConfig;
    takeOver?: boolean;
    rotateProof?: boolean;
    log?: (line: string) => void;
  } = {},
) {
  const cfg = opts.cfg ?? readEdgeConfig();
  const r = await edgeUp(cfg, {
    takeOver: opts.takeOver,
    rotateProof: opts.rotateProof,
    log: opts.log,
  });
  rejoinRunningStacks(opts.log);
  return { cfg, ...r };
}
