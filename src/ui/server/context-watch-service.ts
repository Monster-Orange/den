import { agentPagePath } from "../../shared/agent-links.js";
import {
  agentFilesDir,
  listRecords,
  type AgentRecord,
} from "../../shared/agents/records.js";
import {
  clearCompacting,
  contextWatchSettings,
  instructionWarning,
  readCompacting,
  readInstructionCheck,
  stepCompacting,
  writeCompacting,
  type ContextWatchSettings,
} from "../../shared/agents/context-watch.js";
import type { Compaction } from "../../shared/agents/transcript-follow.js";
import type { NotificationStore } from "../../notifications/notifications.js";
import { getStateDir } from "../../shared/paths.js";

const CHECK_MS = 5000;

export interface ContextWatchDeps {
  stateDir: () => string;
  records: () => AgentRecord[];
  settings: () => ContextWatchSettings;
  compactions: (rec: AgentRecord) => Compaction[] | null;
  store: Pick<NotificationStore, "add">;
  nameOf: (rec: AgentRecord) => string;
  log: (line: string) => void;
  now?: () => number;
}

export function likelyCause(stateDir: string, id: string): string | null {
  const c = readInstructionCheck(agentFilesDir(stateDir, id));
  return c?.over ? instructionWarning(c) : null;
}

export function checkCompactions(d: ContextWatchDeps): string[] {
  const s = d.settings();
  const now = (d.now ?? Date.now)();
  const rang: string[] = [];
  for (const rec of d.records()) {
    if (rec.stoppedAt) continue;
    let list: Compaction[] | null = null;
    try {
      list = d.compactions(rec);
    } catch {
      list = null;
    }
    if (!list) continue;
    const dir = agentFilesDir(d.stateDir(), rec.id);
    const prev = readCompacting(dir);
    const token = rec.resumeToken ?? null;
    const r = stepCompacting(prev, list, token, now, s);
    if (JSON.stringify(r.state) !== JSON.stringify(prev ?? null)) {
      if (r.state.paused !== prev?.paused) pausedSeen = null;
      try {
        writeCompacting(dir, r.state);
      } catch {
        /* empty */
      }
    }
    if (!r.ring) continue;
    rang.push(rec.id);
    const name = d.nameOf(rec);
    const n = r.state.count ?? 0;
    const m = s.loopMinutes;
    const cause = likelyCause(d.stateDir(), rec.id);
    d.log(
      `⚠ ${name} (${rec.id}) in ${rec.workspace} is compacting repeatedly: ${n} automatic compactions in ${m} minutes` +
        (cause ? `; likely cause: ${cause}` : "") +
        (r.state.paused
          ? "; new deliveries wait until a person clears it on the Agents page"
          : ""),
    );
    try {
      d.store.add({
        kind: "service",
        subject: `agent:${rec.id}`,
        scope: `workspace/${rec.workspace}`,
        text: `${name} is compacting repeatedly: ${n} times in ${m} minutes`,
        msg: { key: "bell.m.compacting", vars: { name, n, m } },
        link: agentPagePath(rec.workspace, rec.id),
      });
    } catch {
      /* empty */
    }
  }
  return rang;
}

let pausedSeen: { stateDir: string; at: number; ids: Set<string> } | null =
  null;
const PAUSED_FRESH_MS = 1000;

export function pausedAgents(
  stateDir: string = getStateDir(),
  records: () => AgentRecord[] = () => listRecords(stateDir),
  now: number = Date.now(),
): Set<string> {
  if (
    pausedSeen &&
    pausedSeen.stateDir === stateDir &&
    now - pausedSeen.at < PAUSED_FRESH_MS
  )
    return new Set(pausedSeen.ids);
  const out = new Set<string>();
  try {
    for (const rec of records())
      if (readCompacting(agentFilesDir(stateDir, rec.id))?.paused)
        out.add(rec.id);
  } catch {
    /* empty */
  }
  pausedSeen = { stateDir, at: now, ids: new Set(out) };
  return out;
}

export function clearAgentCompacting(stateDir: string, rec: AgentRecord): void {
  pausedSeen = null;
  writeCompacting(
    agentFilesDir(stateDir, rec.id),
    clearCompacting(rec.resumeToken ?? null),
  );
}

let timer: NodeJS.Timeout | null = null;

export function startContextWatch(o: { log: (line: string) => void }): void {
  if (timer) return;
  let busy = false;
  let deps: ContextWatchDeps | null = null;
  const beat = async () => {
    if (busy) return;
    busy = true;
    try {
      if (!deps) {
        const { getRuntime } = await import("../../shared/agents/runtimes.js");
        const { readUserConfig } = await import("../../shared/den-config.js");
        const { notificationDeps } =
          await import("../../notifications/notification-service.js");
        const { webDeps } = await import("../../agents/agent-routes.js");
        const wd = webDeps();
        deps = {
          stateDir: getStateDir,
          records: () => listRecords(getStateDir()),
          settings: () => {
            try {
              return contextWatchSettings(readUserConfig().agent_context);
            } catch {
              return contextWatchSettings(undefined);
            }
          },
          compactions: (rec) => {
            let readMaxBytes: number | undefined;
            try {
              readMaxBytes = wd.agentsConfig().turnReadMaxBytes;
            } catch {
              readMaxBytes = undefined;
            }
            return (
              getRuntime(rec.runtime)?.compactions?.(rec, wd.env, {
                readMaxBytes,
              }) ?? null
            );
          },
          store: notificationDeps().store,
          nameOf: (rec) => rec.displayName || rec.persona || rec.id,
          log: o.log,
        };
      }
      checkCompactions(deps);
    } catch {
      /* empty */
    } finally {
      busy = false;
    }
  };
  timer = setInterval(() => void beat(), CHECK_MS);
  timer.unref();
}

export function startAgentWatches(
  cli: string,
  serverLog: (line: string, kind: string) => void,
): void {
  const log = (l: string) => serverLog(`  ${l}`, "warn");
  startContextWatch({ log });
  void Promise.all([
    import("../../agents/agent-routes.js"),
    import("../../agents/den-ask-service.js"),
  ]).then(([r, m]) => m.startDenAsk({ cli, log, deps: r.webDeps }));
}
