import * as fs from "fs";
import * as nodePath from "path";
import {
  DEN_SERVICES_DIR,
  getActiveWorkspace,
  parseAddress,
} from "../../projects/environment-manager/workspaces.js";
import { markSetupSucceeded } from "../../projects/environment-manager/workspace-manager.js";

export function markManagedSetupDone(address: string): void {
  const ws = getActiveWorkspace();
  if (!ws) return;
  const { repoName } = parseAddress(address);
  for (const [key, entry] of Object.entries(ws.config.services)) {
    if (entry.mode !== "managed" || parseAddress(key).repoName !== repoName)
      continue;
    const dir = nodePath.join(
      DEN_SERVICES_DIR,
      repoName,
      entry.branch ?? "main",
    );
    if (fs.existsSync(dir)) markSetupSucceeded(dir);
  }
}
