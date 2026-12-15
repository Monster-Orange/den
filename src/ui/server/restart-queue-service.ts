import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  RestartQueue,
  type RestartQueueConfig,
} from "../../shared/agents/restart-queue.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { agentsResume, type UserConfig } from "../../shared/den-config.js";
import type { NotificationStore } from "../../notifications/notifications.js";
import { getStateDir } from "../../shared/paths.js";
import { readRecord } from "../../shared/agents/records.js";

export const RESTARTS_SUBJECT = "record:agents-restart-queue";

export function noteRestartsWaiting(
  store: Pick<NotificationStore, "add" | "remove">,
  n: number,
): void {
  if (n <= 0) {
    store.remove((x) => x.subject === RESTARTS_SUBJECT && !x.read);
    return;
  }
  store.add({
    kind: "service",
    subject: RESTARTS_SUBJECT,
    scope: "workspace/den-server",
    text: `${n} agent${n === 1 ? "" : "s"} waiting to restart, a few at a time`,
    msg: { key: "bell.m.restartsWaiting", vars: { n } },
    link: "/agents",
  });
}

export {
  clearRestartsWaiting,
  readRestartsWaiting,
  restartsWaitingFile,
  type RestartsWaiting,
} from "../../shared/agents/restarts-waiting.js";
import {
  clearRestartsWaiting,
  restartsWaitingFile,
} from "../../shared/agents/restarts-waiting.js";

export function agentsWaitingOf(
  jobs: readonly { id: string; why: string }[],
): string[] {
  return jobs.filter((j) => j.why !== "services").map((j) => j.id);
}

export function queueConfig(
  read?: () => UserConfig,
  log?: (line: string) => void,
): RestartQueueConfig {
  let c;
  try {
    c = agentsResume(read);
  } catch (e) {
    log?.(`  ⚠ ${(e as Error).message}: the defaults apply`);
    c = agentsResume(() => ({}) as UserConfig);
  }
  return {
    batch: c.batch,
    gapMs: c.gapSeconds * 1000,
    loadCeiling: c.loadCeiling,
    maxWaitMs: c.maxWaitSeconds * 1000,
  };
}

export function capRefusal(e: unknown): string | null {
  return e instanceof Error && (e as { code?: unknown }).code === "cap"
    ? e.message
    : null;
}

export function stillWanted(
  stateDir: string,
  id: string,
  heldAt: number,
): boolean {
  const rec = readRecord(stateDir, id);
  if (!rec) return false;
  const stopped = rec.stoppedAt ? Date.parse(rec.stoppedAt) : NaN;
  return !(stopped >= heldAt);
}

let queue: RestartQueue | null = null;
let logTo: ((line: string) => void) | undefined;
let storeOf: (() => Pick<NotificationStore, "add" | "remove">) | undefined;

export function restartQueue(
  o: {
    log?: (line: string) => void;
    store?: () => Pick<NotificationStore, "add" | "remove">;
  } = {},
): RestartQueue {
  if (o.log) logTo = o.log;
  if (o.store) storeOf = o.store;
  if (queue) return queue;
  clearRestartsWaiting(getStateDir());
  try {
    if (storeOf) noteRestartsWaiting(storeOf(), 0);
  } catch {
    /* empty */
  }
  let told = 0;
  let saidBad = "";
  let writing = false;
  const q: RestartQueue = new RestartQueue({
    config: () =>
      queueConfig(undefined, (line) => {
        if (line !== saidBad) logTo?.(line);
        saidBad = line;
      }),
    load: () => os.loadavg()[0],
    sleep: (ms) =>
      new Promise<void>((go) => {
        const t = setTimeout(go, ms);
        t.unref?.();
      }),
    log: (line) => logTo?.(line),
    heldBy: capRefusal,
    stillWanted: (id, heldAt) => stillWanted(getStateDir(), id, heldAt),
    changed: () => {
      if (writing) return;
      writing = true;
      setImmediate(() => {
        writing = false;
        written();
      });
    },
  });
  const written = () => {
    const ids = agentsWaitingOf(q.waiting());
    const n = ids.length;
    try {
      const f = restartsWaitingFile(getStateDir());
      fs.mkdirSync(path.dirname(f), { recursive: true });
      writeFileAtomic(
        f,
        JSON.stringify({ waiting: n, ids, at: new Date().toISOString() }) +
          "\n",
      );
    } catch {
      /* empty */
    }
    if (n === told) return;
    told = n;
    try {
      if (storeOf) noteRestartsWaiting(storeOf(), n);
    } catch {
      /* empty */
    }
  };
  queue = q;
  return q;
}

export function loadWaitOf(q: {
  pausedFor(): "load" | null;
  waiting(): { id: string; why: string }[];
}): { why: "load"; n: number } | null {
  const n = q.waiting().filter((j) => j.why === "tools").length;
  return q.pausedFor() === "load" && n > 0 ? { why: "load", n } : null;
}

export function loadWait(): { why: "load"; n: number } | null {
  return loadWaitOf(restartQueue());
}
