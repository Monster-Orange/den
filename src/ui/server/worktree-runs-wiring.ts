import { worktreeServer } from "../../projects/worktree-run/server.js";
import { readManifest } from "../../projects/manifest/read-manifest.js";
import { openUrlFor } from "../../projects/open-url.js";
import { stackEdgeLink } from "../../edge/edge-link.js";
import { getSudoEnv, prewarmSudo } from "../../secrets/sudo-store.js";

const SWEEP_MS = 15_000;

export function startWorktreeRuns(log: (line: string) => void) {
  const server = worktreeServer({
    urlFor: (resolved) => {
      const manifest = readManifest(resolved.repoPath);
      if (!manifest) return null;
      const health = manifest.services?.[resolved.subsystem]?.health?.local;
      return openUrlFor({
        manifest,
        subsystem: resolved.subsystem,
        repoName: resolved.repoName,
        env: "local",
        healthUrl: health && "url" in health ? health.url : null,
        ...stackEdgeLink(),
      });
    },
    env: () => getSudoEnv(),
    prewarm: () => prewarmSudo(),
    endedAgents: async (agents) =>
      (await import("../../notifications/notification-service.js")).endedAgents(
        agents,
      ),
  });
  const sweep = () =>
    void server
      .sweep()
      .catch((e) => log(`worktree runs: ${(e as Error).message}`));
  setInterval(sweep, SWEEP_MS).unref();
  sweep();
  return server;
}
