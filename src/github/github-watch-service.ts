import * as path from "node:path";
import { readUserConfig } from "../shared/den-config.js";
import { ghGet } from "./watch/gh-http.js";
import { githubWatchSettings } from "./watch/settings.js";
import { watchStatusFile } from "./watch/status-line.js";
import { GithubWatcher } from "./watch/watcher.js";
import { WatchFollowUps } from "./watch/follow-up.js";
import type { Delivery } from "../hub-link/hub-delivery.js";
import { getDistRoot, getStateDir } from "../shared/paths.js";
import {
  agentSandboxPolicy,
  sandboxReadsFile,
} from "../shared/agents/sandbox.js";
import { agentSandboxInput } from "../agents/deps-cli.js";
import { runGh } from "../reports/report-routes.js";

const PUMP_MS = 5000;

function settingsNow() {
  try {
    return githubWatchSettings(readUserConfig());
  } catch {
    return githubWatchSettings({});
  }
}

let watcher: GithubWatcher | null = null;
let timer: NodeJS.Timeout | null = null;
let relay: (dv: Delivery) => Promise<boolean> = async () => false;

export function githubWatcher(): GithubWatcher {
  if (!watcher)
    watcher = new GithubWatcher({
      get: ghGet(runGh),
      settings: settingsNow,
      relay: (dv) => relay(dv),
      file: path.join(getStateDir(), "github", "watches.json"),
      statusFile: watchStatusFile(getStateDir()),
    });
  return watcher;
}

let followUps: WatchFollowUps | null = null;

export function watchFollowUps(): WatchFollowUps {
  if (!followUps)
    followUps = new WatchFollowUps({
      get: ghGet(runGh),
      relay: (dv) => relay(dv),
      watches: () => githubWatcher().watches,
      retellMinutes: () => settingsNow().retellMinutes,
      retellTries: () => settingsNow().retellTries,
      intervalSeconds: () => settingsNow().intervalSeconds,
      mayCall: () => githubWatcher().mayCall(),
      noteAnswer: (r) => githubWatcher().noteAnswer(r),
      canRead: (agent, file) =>
        sandboxReadsFile(
          file,
          agentSandboxPolicy(
            agentSandboxInput({
              stateDir: getStateDir(),
              distRoot: getDistRoot(),
              env: process.env,
              agentId: agent,
            }),
          ),
        ),
      maxOpenHours: () => settingsNow().maxOpenHours,
      file: path.join(getStateDir(), "github", "follow-ups.json"),
    });
  return followUps;
}

export function startGithubWatch(d: {
  relay: (dv: Delivery) => Promise<boolean>;
  log?: (line: string) => void;
}): void {
  relay = d.relay;
  const w = githubWatcher();
  if (timer) clearInterval(timer);
  let busy = false;
  timer = setInterval(() => {
    if (busy) return;
    busy = true;
    w.tick()
      .then(() => w.deliver())
      .then(() => watchFollowUps().tick())
      .catch((e) =>
        d.log?.(
          `github watch: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
        ),
      )
      .finally(() => (busy = false));
  }, PUMP_MS);
  timer.unref();
}
