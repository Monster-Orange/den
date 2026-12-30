import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { adoptedMark } from "../../edge/adopted-guard.js";
import { syncEdgeRoutes } from "../../edge/live-sync.js";
import { clearRejected } from "../../edge/rejected-routes.js";
import { withoutAddedOp } from "../../secrets/command-op.js";
import type { EdgeConfig } from "../../edge/types.js";
import { stackRoutesFile } from "./route-write.js";
import { usedByOthers } from "./stack-rows.js";

export function downBeforeUnrouting(o: {
  edge: EdgeConfig;
  container: string;
  project: string;
  networks: string[];
  shared: boolean;
  down: () => void;
  rejoin: (cut: string[]) => void;
}): void {
  const cut = o.networks.filter(
    (n) =>
      !usedByOthers(o.edge, n, o.project) &&
      spawnSync("docker", ["network", "disconnect", n, o.container], {
        env: withoutAddedOp({ ...process.env }),
      }).status === 0,
  );
  try {
    o.down();
  } catch (e) {
    o.rejoin(cut);
    throw e;
  }
  const routes = stackRoutesFile(o.edge, o.project);
  if (!adoptedMark(o.edge.stateDir)) {
    fs.rmSync(routes, { force: true });
    clearRejected(o.edge.stateDir, path.basename(routes));
  }
  if (!o.shared) syncEdgeRoutes(o.edge);
}
