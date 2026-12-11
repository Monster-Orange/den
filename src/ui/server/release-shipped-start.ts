import {
  reportShipped,
  watchedProducts,
  type ShippedDeps,
} from "../../hub-link/hub-release-shipped.js";
import { readWorkspacesFile } from "../../projects/environment-manager/workspaces.js";
import { projectRepos } from "../../projects/project-repos.js";
import {
  readDenConfig,
  readServerAgentConfig,
} from "../../shared/den-config.js";
import { getStateDir } from "../../shared/paths.js";

const EVERY_MS = 10 * 60_000;
let last = 0;
let busy = false;

export async function reportShippedNow(
  hub: ShippedDeps["hub"],
  now = Date.now(),
): Promise<void> {
  if (busy || now - last < EVERY_MS) return;
  busy = true;
  last = now;
  try {
    const { githubWatcher } =
      await import("../../github/github-watch-service.js");
    if (githubWatcher().paused()) return;
    const { runGh } = await import("../../reports/report-routes.js");
    await reportShipped({
      stateDir: getStateDir(),
      products: watchedProducts(readDenConfig().release),
      lead: () => readServerAgentConfig().role === "lead",
      held: () =>
        new Set(
          Object.keys(readWorkspacesFile().workspaces).flatMap(projectRepos),
        ),
      hub,
      gh: runGh,
      log: (line) => console.warn(line),
    });
  } finally {
    busy = false;
  }
}
