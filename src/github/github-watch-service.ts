import * as path from "node:path";
import { readUserConfig } from "../shared/den-config.js";
import { ghGet } from "./watch/gh-http.js";
import { githubWatchSettings } from "./watch/settings.js";
import { watchStatusFile } from "./watch/status-line.js";
import { startWatchPump } from "./watch/pump.js";
import { GithubWatcher } from "./watch/watcher.js";
import { WatchFollowUps } from "./watch/follow-up.js";
import type { Delivery } from "../hub-link/hub-delivery.js";
import { getDistRoot, getStateDir } from "../shared/paths.js";
import { agentReadPath } from "../agents/agent-read-path.js";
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
let stopPump: (() => void) | null = null;
let relay: (dv: Delivery) => Promise<boolean> = async () => false;
let landed: ((id: string) => boolean) | undefined;
let logLine: ((line: string) => void) | undefined;

export function githubWatcher(): GithubWatcher {
  if (!watcher)
    watcher = new GithubWatcher({
      get: ghGet(runGh),
      settings: settingsNow,
      relay: (dv) => relay(dv),
      landed: (id) => landed?.(id) ?? true,
      log: (l) => logLine?.(l),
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
      mayCall: () => !githubWatcher().paused(),
      noteAnswer: (r) => githubWatcher().noteRate(r),
      readPath: (agent, file) =>
        agentReadPath(
          {
            stateDir: getStateDir(),
            distRoot: getDistRoot(),
            env: process.env,
            agentId: agent,
          },
          file,
        ),
      maxOpenHours: () => settingsNow().maxOpenHours,
      file: path.join(getStateDir(), "github", "follow-ups.json"),
    });
  return followUps;
}

export function startGithubWatch(d: {
  relay: (dv: Delivery) => Promise<boolean>;
  landed?: (id: string) => boolean;
  log?: (line: string) => void;
}): void {
  relay = d.relay;
  landed = d.landed;
  logLine = d.log;
  const w = githubWatcher();
  stopPump?.();
  stopPump = startWatchPump({
    tick: () => w.tick(),
    deliver: () => w.deliver(),
    followUps: () => watchFollowUps().tick(),
    everyMs: PUMP_MS,
    log: d.log,
  });
}
