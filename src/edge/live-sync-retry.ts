import { safeSyncRoutes } from "./live-sync.js";

const [container, stateDir, mode] = process.argv.slice(2);
if (container && stateDir)
  safeSyncRoutes(container, stateDir, {
    lockWaitMs: 3000,
    requireLabel: mode === "label",
  });
