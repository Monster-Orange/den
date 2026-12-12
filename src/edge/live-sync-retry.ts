import { safeSyncRoutes } from "./live-sync.js";

const [container, stateDir] = process.argv.slice(2);
if (container && stateDir)
  safeSyncRoutes(container, stateDir, { lockWaitMs: 3000 });
