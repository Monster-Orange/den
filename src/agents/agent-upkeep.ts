import * as fs from "fs";
import { stableNode } from "../shared/stable-node.js";
import * as path from "path";
import {
  ROTATION_TICK_MS,
  TRUST_DECLINED,
  TRUST_WAITING,
  agentsOfSessions,
  busyAgentHolds,
  cancelStalePersonaChanges,
  endedAfterHostRestart,
  exitTick,
  markInterrupted,
  migrateAgentLinksPaced,
  modeCheck,
  modeRestartDetail,
  noteNotBackAfterHostRestart,
  pruneStopped,
  resumeAfterHostRestart,
  rotationTick,
  handoffQueueTick,
  runningAgentIds,
  skillPackCheck,
  skillPackRestartDetail,
  trustTick,
  accountTick,
  undoUnbegunRelaunches,
} from "./agent-ops.js";
import type {
  AgentsResolved,
  ExitEvent,
  HandoffQueueEvent,
} from "./agent-ops.js";
import {
  CONSOLE_AWAY_FILE,
  consoleOwnerUid,
  stepConsole,
} from "../shared/console-away.js";
import type { ConsoleBack } from "../shared/console-away.js";
import {
  HOST_RESTART_ACTION,
  HOST_RESTART_TITLE,
  writeHostRefreshState,
} from "../sessions/host-refresh-state.js";
import type { HostRefreshState } from "../sessions/host-refresh-state.js";
import {
  agentsModeCheckSeconds,
  agentsTrustCheckSeconds,
  configuredRemoveStoppedAfter,
  uiConsoleCheckSeconds,
  uiRestartWaitSeconds,
} from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import { noteCapsHeld } from "../notifications/cap-bell.js";
import { product } from "../shared/product.js";
import { recordAction } from "../logs-audit/audit.js";
import { webDeps } from "./agent-route-base.js";
import type { AgentRouteDeps } from "./agent-route-base.js";
import { hubAnswers } from "./agent-route-helpers.js";

export function noteStartedWithoutHub(
  store: Pick<
    import("../notifications/notifications.js").NotificationStore,
    "add"
  >,
  ids: readonly string[],
): void {
  const n = ids.length;
  if (!n) return;
  store.add({
    kind: "service",
    subject: "record:agents-without-hub",
    scope: "workspace/den-server",
    text: `${n} agent${n === 1 ? "" : "s"} started without Hub`,
    msg: { key: "bell.m.noHub", vars: { n } },
    link: "/agents",
  });
}

export function noteHostRestarted(
  store: Pick<
    import("../notifications/notifications.js").NotificationStore,
    "add"
  >,
  title: string,
  resumed: readonly string[],
  terminals: number,
  cut: readonly string[] = [],
): void {
  const names = resumed.join(", ");
  const n = resumed.length;
  const cutNames = n ? cut.join(", ") : "";
  const cutLine = cutNames
    ? ` Cut mid-turn, and told to check their last step and carry on: ${cutNames}.`
    : "";
  store.add({
    kind: "service",
    subject: "record:terminal-host-restarted",
    scope: "workspace/den-server",
    text:
      `${title} restarted its terminal host on the installed version, so new agents and terminals start again. ` +
      (n && terminals
        ? `Agents resumed: ${names}. Terminals that ended: ${terminals}.`
        : n
          ? `Agents resumed: ${names}. No terminal was running.`
          : terminals
            ? `No agent was running. Terminals that ended: ${terminals}.`
            : "No agent or terminal was running.") +
      cutLine,
    msg: {
      key:
        `bell.m.hostRestarted${n && terminals ? "" : n ? "Agents" : terminals ? "Terminals" : "None"}` +
        (cutNames ? "Cut" : ""),
      vars: { names, terminals, ...(cutNames ? { cut: cutNames } : {}) },
    },
    link: "/agents",
  });
}

type Restarted = Extract<
  import("../sessions/host-refresh.js").RefreshResult,
  { did: "restarted" }
>;

export function hostRestartAudit(r: Restarted): {
  detail: string;
  code: "restarted";
  counts: { resumed: number; failed: number; cut: number };
  agents: {
    resumed: string[];
    failed: { agent: string; why: string }[];
    cut: string[];
  };
} {
  const detail =
    `terminal host restarted (pid ${r.from} → ${r.to}): ` +
    `resumed ${r.resumed.length}, failed ${r.failed.length}, cut mid-turn ${r.busy.length}; ` +
    `open terminals ended: ${r.terminals}; ${r.why}`;
  return {
    detail: detail.slice(0, 400),
    code: "restarted",
    counts: {
      resumed: r.resumed.length,
      failed: r.failed.length,
      cut: r.busy.length,
    },
    agents: {
      resumed: [...r.resumed],
      failed: [...r.failed],
      cut: [...r.busy],
    },
  };
}

export function hostKeptAudit(r: {
  did: "kept";
  from: string | null;
  to: string | null;
}): string {
  return `host kept: code unchanged (${r.from ?? "unknown"} → ${r.to ?? "unknown"})`;
}

export function hostKeptAction(r: Parameters<typeof hostKeptAudit>[0]) {
  return { verb: "terminal-host", detail: hostKeptAudit(r), code: "kept" };
}

export function hostFailedAction(why: string) {
  return {
    verb: "terminal-host",
    detail: hostRefreshFailedLine(why).slice(0, 400),
    code: "failed",
  };
}

async function reregisterLoginItems(): Promise<void> {
  const os = await import("os");
  const { spawnSync } = await import("child_process");
  const { readWebServiceConfig } = await import("../shared/den-config.js");
  const { getDistRoot } = await import("../shared/paths.js");
  const { serviceJobState } = await import("../doctor/doctor-where.js");
  const { hostLabel } = await import("../projects/service-command.js");
  const { rewriteLoginItemNode, reloadLoginItem } =
    await import("../shared/login-item-node.js");
  const home = os.homedir();
  const uid = process.getuid?.() ?? 0;
  const { label } = readWebServiceConfig(undefined, getDistRoot(), home);
  const web = serviceJobState(label, home, uid);
  if (web) rewriteLoginItemNode(web.plist);
  const host = serviceJobState(hostLabel(label), home, uid);
  if (!host || !rewriteLoginItemNode(host.plist)) return;
  await reloadLoginItem({
    label: hostLabel(label),
    plist: host.plist,
    domain: host.domain,
    run: async (argv) =>
      spawnSync(argv[0]!, argv.slice(1), { stdio: "ignore" }).status ?? 1,
  });
}

export async function refreshTerminalHost(
  d: AgentsResolved,
  log: (line: string) => void,
  by: "start" | "held" = "start",
  o: { idleOnly?: boolean } = {},
): Promise<import("../sessions/host-refresh.js").RefreshResult | null> {
  let waitS = 900;
  let note = true;
  let checkS = 30;
  try {
    const cfg = await import("../shared/den-config.js");
    const s = cfg.readSessionsConfig();
    waitS = s.hostRestartWaitSeconds;
    note = s.hostRestartNote;
    checkS = s.hostRestartCheckSeconds;
  } catch {
    /* empty */
  }
  if (hostRefreshing) return null;
  hostRefreshing = true;
  try {
    return await refreshAndReport(d, log, {
      waitS,
      note,
      checkS,
      by,
      idleOnly: o.idleOnly === true,
    });
  } finally {
    hostRefreshing = false;
  }
}

let hostRefreshing = false;

export const terminalHostRefreshing = (): boolean => hostRefreshing;

export function hostRefreshFailedLine(why: string): string {
  return `terminal host not restarted: ${why}; ask for "${HOST_RESTART_TITLE}" (the held write ${HOST_RESTART_ACTION}; doctor offers it)`;
}

async function refreshAndReport(
  d: AgentsResolved,
  log: (line: string) => void,
  o: {
    waitS: number;
    note: boolean;
    checkS: number;
    by: "start" | "held";
    idleOnly?: boolean;
  },
): Promise<import("../sessions/host-refresh.js").RefreshResult> {
  const { refreshSessionHost, HOST_RESTART_NOTE } =
    await import("../sessions/host-refresh.js");
  const { sessionPaths } = await import("../sessions/paths.js");
  const { installedPtyModule } = await import("../sessions/pty.js");
  const { engineVersion } = await import("../shared/paths.js");
  const { hostCodeId } = await import("../sessions/host-code.js");
  const { waitS, note, checkS, by } = o;
  const stateDir = d.stateDir();
  const startedAt = new Date().toISOString();
  const state = (
    s: Pick<HostRefreshState, "state"> & Partial<HostRefreshState>,
  ) =>
    writeHostRefreshState(stateDir, {
      startedAt,
      waitSeconds: waitS,
      pid: process.pid,
      by,
      ...s,
    });
  let waitWhy: string | null = null;
  let heldBy = "";
  const r = await refreshSessionHost({
    onWait: ({ why }) => {
      waitWhy = why;
      state({ state: "waiting", why });
    },
    connectExisting: () => d.connectExisting(),
    connect: () => d.connect(),
    socket: sessionPaths(d.stateDir()).socket,
    installed: () => ({
      den: engineVersion() ?? null,
      code: hostCodeId(),
      pty: installedPtyModule(),
      node: stableNode(),
    }),
    running: () => runningAgentIds(d),
    busy: async (ids) => {
      const holds = await busyAgentHolds(d, ids);
      const jobs = holds.flatMap((h) =>
        h.job ? [{ agent: h.agent, minutes: h.job.minutes }] : [],
      );
      const key = JSON.stringify(jobs);
      if (waitWhy !== null && key !== heldBy) {
        heldBy = key;
        state({
          state: "waiting",
          why: waitWhy,
          ...(jobs.length ? { jobs } : {}),
        });
      }
      return holds.map((h) => h.agent);
    },
    waitMs: waitS * 1000,
    cutNote: note ? HOST_RESTART_NOTE : null,
    resume: (id, n) => resumeAfterHostRestart(d, id, n),
    reregister: reregisterLoginItems,
    agentsOf: async (sessions) => agentsOfSessions(d, sessions),
    ended: (ids) => endedAfterHostRestart(d, ids),
    checkMs: checkS * 1000,
    log: (l) => log(`  ${l}`),
    ...(o.idleOnly ? { idleOnly: true } : {}),
  });
  const endedAt = new Date().toISOString();
  if (r.did === "failed") {
    state({ state: "failed", why: r.why, endedAt });
    const line = hostRefreshFailedLine(r.why);
    log(`  ⚠ ${line}`);
    recordAction(null, hostFailedAction(r.why));
    return r;
  }
  state({
    state: r.did,
    endedAt,
    ...(r.did === "restarted" ? { why: r.why } : {}),
  });
  if (r.did === "kept") {
    const k = hostKeptAction(r);
    log(`  terminal ${k.detail}`);
    recordAction(null, k);
    return r;
  }
  if (r.did !== "restarted") return r;
  const a = hostRestartAudit(r);
  log(
    `  ${a.detail}` +
      (r.busy.length ? `; cut mid-turn: ${r.busy.join(", ")}` : "") +
      `; agents resumed: ${r.resumed.join(", ") || "none"}` +
      (r.failed.length
        ? `; not resumed: ${r.failed.map((f) => `${f.agent} (${f.why})`).join(", ")}`
        : ""),
  );
  recordAction(null, {
    verb: "terminal-host",
    detail: a.detail,
    code: a.code,
    counts: a.counts,
    agents: a.agents,
  });
  for (const f of r.failed)
    try {
      noteNotBackAfterHostRestart(d, f.agent, f.why);
    } catch (e) {
      log(`  ⚠ agent ${f.agent}: ${(e as Error).message}`);
    }
  try {
    const { notificationDeps } =
      await import("../notifications/notification-service.js");
    noteHostRestarted(
      notificationDeps().store,
      product().title,
      r.resumed,
      r.terminals,
      r.busy,
    );
  } catch {
    /* empty */
  }
  return r;
}

export function noteRanWhileAway(
  store: Pick<
    import("../notifications/notifications.js").NotificationStore,
    "add"
  >,
  kept: readonly string[],
  back: readonly string[],
): void {
  if (!kept.length && !back.length) return;
  const names = [...kept, ...back].join(", ");
  store.add({
    kind: "service",
    subject: "record:agents-ran-while-away",
    scope: "workspace/den-server",
    text: `While Den was away, ${kept.length} kept running and ${back.length} came back: ${names}`,
    msg: {
      key: "bell.m.ranAway",
      vars: { kept: kept.length, back: back.length, names },
    },
    link: "/agents",
  });
}

export function noteRanWhileLoggedOut(
  store: Pick<
    import("../notifications/notifications.js").NotificationStore,
    "add"
  >,
  back: ConsoleBack,
): void {
  const min = Math.max(1, Math.round(back.awayMs / 60_000));
  const ran = [...back.kept, ...back.started];
  if (ran.length) {
    const names = ran.join(", ");
    store.add({
      kind: "service",
      subject: "record:agents-ran-while-logged-out",
      scope: "workspace/den-server",
      text: `While you were logged out (${min} min), these agents ran: ${names}`,
      msg: { key: "bell.m.ranLoggedOut", vars: { min, names } },
      link: "/agents",
    });
  }
  if (back.ended.length) {
    const names = back.ended.join(", ");
    store.add({
      kind: "service",
      subject: "record:agents-stopped-while-logged-out",
      scope: "workspace/den-server",
      text: `While you were logged out (${min} min), these agents stopped: ${names}`,
      msg: { key: "bell.m.stoppedLoggedOut", vars: { min, names } },
      link: "/agents",
    });
  }
}

export function consoleTick(d: {
  stateDir: string;
  me: number;
  owner: () => number | null;
  running: () => string[];
  now: () => number;
  waitMs: number;
  store: Pick<
    import("../notifications/notifications.js").NotificationStore,
    "add"
  >;
}): ConsoleBack | null {
  const r = stepConsole(d.stateDir, {
    me: d.me,
    owner: d.owner(),
    running: d.running(),
    now: d.now(),
  });
  if (r.back && r.back.awayMs > d.waitMs) {
    noteRanWhileLoggedOut(d.store, r.back);
    return r.back;
  }
  return null;
}

type NoteStore = Pick<
  import("../notifications/notifications.js").NotificationStore,
  "add"
>;

export async function logoutWatchTick(d: {
  me: number;
  owner: () => number | null;
  stateDir: string;
  running: () => Promise<string[]>;
  store: () => NoteStore | Promise<NoteStore>;
  now: () => number;
  waitMs: number;
}): Promise<ConsoleBack | null> {
  if (d.me === 0) return null;
  const owner = d.owner();
  if (owner === null) return null;
  const away = fs.existsSync(path.join(d.stateDir, CONSOLE_AWAY_FILE));
  if ((owner === d.me) !== away) return null;
  let running: string[];
  try {
    running = await d.running();
  } catch {
    return null;
  }
  const store = await d.store();
  return consoleTick({
    stateDir: d.stateDir,
    me: d.me,
    owner: () => owner,
    running: () => running,
    now: d.now,
    waitMs: d.waitMs,
    store,
  });
}

export function startLogoutWatch(
  log: (line: string) => void,
  deps: AgentRouteDeps = {},
  env: {
    platform?: NodeJS.Platform;
    uid?: number | null;
    every?: (fn: () => void, ms: number) => void;
  } = {},
): boolean {
  const platform = env.platform ?? process.platform;
  const me =
    env.uid !== undefined
      ? env.uid
      : typeof process.getuid === "function"
        ? process.getuid()
        : null;
  if (platform !== "darwin" || me === null || me === 0) return false;
  const every =
    env.every ??
    ((fn: () => void, ms: number) => {
      setInterval(fn, ms).unref();
    });
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const back = await logoutWatchTick({
        me,
        owner: () => consoleOwnerUid(),
        stateDir: getStateDir(),
        running: () => runningAgentIds(webDeps(deps.agents)),
        store: async () =>
          (
            await import("../notifications/notification-service.js")
          ).notificationDeps().store,
        now: () => Date.now(),
        waitMs: uiRestartWaitSeconds() * 1000,
      });
      if (back)
        log(
          `Ran while you were logged out (${Math.round(back.awayMs / 60_000)} min): kept running: ${back.kept.join(", ") || "none"} · started: ${back.started.join(", ") || "none"} · ended: ${back.ended.join(", ") || "none"}`,
        );
    } catch {
      /* empty */
    } finally {
      busy = false;
    }
  };
  void tick();
  every(() => void tick(), uiConsoleCheckSeconds() * 1000);
  return true;
}

const PRUNE_EVERY_MS = 60 * 60 * 1000;

export function startAgentUpkeep(
  log: (line: string) => void,
  deps: AgentRouteDeps & { delayMs?: number } = {},
): void {
  const d = webDeps(deps.agents);
  const restart = async () => {
    try {
      const m = await migrateAgentLinksPaced(d);
      if (m.linked.length || m.unlinked.length)
        log(
          `Agents linked to their project: ${[...m.linked, ...m.unlinked].join(", ")}` +
            (m.unlinked.length
              ? ` · on no one repo: ${m.unlinked.join(", ")} (agents doctor)`
              : ""),
        );
    } catch (e) {
      log(`  ⚠ agent links: ${(e as Error).message}`);
    }
    try {
      for (const c of cancelStalePersonaChanges(d)) {
        const what = `persona ${c.id} in ${c.workspace}: ${c.from} → ${c.to}, by ${c.by ?? "this machine"}`;
        recordAction(null, {
          verb: "agents",
          detail: what,
          outcome: "refused",
          reason: "persona change cancelled: Den restarted",
        });
        log(`Persona change cancelled (Den restarted): ${what}`);
      }
    } catch (e) {
      log(`  ⚠ persona changes after the restart: ${(e as Error).message}`);
    }
    try {
      await refreshTerminalHost(d, log);
    } catch (e) {
      log(`  ⚠ terminal host after the restart: ${(e as Error).message}`);
    }
    try {
      let restoreAll = true;
      let waitS = 120;
      try {
        const cfg = await import("../shared/den-config.js");
        restoreAll = cfg.agentsRestoreOnBoot();
        waitS = cfg.agentsRestoreHubWaitSeconds();
      } catch (e) {
        log(`  ⚠ ${(e as Error).message}`);
      }
      const hubUp = await hubAnswers();
      const { restartQueue } =
        await import("../ui/server/restart-queue-service.js");
      const { notificationDeps: bell } =
        await import("../notifications/notification-service.js");
      const queue = restartQueue({ log, store: () => bell().store });
      const f = await markInterrupted(d, {
        restoreAll,
        ...(hubUp ? { hubUp, hubWaitMs: waitS * 1000 } : {}),
        queue,
      });
      if (f.withoutHub.length) {
        log(
          `  ⚠ Hub didn't answer in ${waitS} s: started without Hub's tools: ${f.withoutHub.join(", ")} (Den restarts them once Hub answers)`,
        );
        try {
          const { notificationDeps } =
            await import("../notifications/notification-service.js");
          noteStartedWithoutHub(notificationDeps().store, f.withoutHub);
        } catch {
          /* empty */
        }
      }
      try {
        const { webAwayMs } = await import("../updates/crash-loop.js");
        const { getStateDir } = await import("../shared/paths.js");
        const cfg = await import("../shared/den-config.js");
        const away = webAwayMs(getStateDir());
        if (
          away !== null &&
          away > cfg.uiRestartWaitSeconds() * 1000 &&
          (f.kept.length || f.resumed.length)
        ) {
          log(
            `Ran while Den was away (${Math.round(away / 60_000)} min): kept running: ${f.kept.join(", ") || "none"} · came back: ${f.resumed.join(", ") || "none"}`,
          );
          const { notificationDeps } =
            await import("../notifications/notification-service.js");
          noteRanWhileAway(notificationDeps().store, f.kept, f.resumed);
        }
      } catch {
        /* empty */
      }
      if (f.interrupted.length)
        log(
          `Agents interrupted when Den restarted: ${f.interrupted.join(", ")}` +
            (f.resumed.length ? ` · resumed: ${f.resumed.join(", ")}` : ""),
        );
      for (const x of f.failed)
        log(`  ⚠ agent ${x.agent} did not resume: ${x.why}`);
      if (f.failed.length) await noteCapsHeld(d.stateDir(), f.failed);
    } catch (e) {
      log(`  ⚠ agents after the restart: ${(e as Error).message}`);
    }
    await import("../notifications/notification-service.js")
      .then((m) => m.reconcileKeptWaits())
      .catch(() => undefined);
    void startUpdateRefresh(d, log);
  };
  const prune = async () => {
    try {
      const gone = await pruneStopped(d, configuredRemoveStoppedAfter());
      if (gone.length) log(`Removed stopped agents: ${gone.join(", ")}`);
    } catch (e) {
      log(`  ⚠ agents.remove_stopped_after: ${(e as Error).message}`);
    }
  };
  let looking = false;
  const rotate = async () => {
    if (looking || hostRefreshing) return;
    looking = true;
    try {
      for (const e of await rotationTick(d)) {
        const who = `${e.agent} in ${e.workspace}`;
        if (e.kind === "relaunched") {
          const what = `relaunch ${who} from its handoff (${e.why}), by itself; the old conversation ${e.old ?? "?"} is kept`;
          recordAction(null, { verb: "agents", detail: what });
          log(`Relaunched ${who} from its handoff after ${e.why}`);
        } else if (e.kind === "ended") log(`Ended ${who}: its PR is done`);
        else if (e.kind === "asked")
          log(`Asked ${who} for its handoff (${e.asked} of 2)`);
        else if (e.kind === "waiting")
          log(
            `Rotation of ${who} waits: ${e.running} background item(s) it started still run`,
          );
        else if (e.kind === "fell-back")
          log(
            `  ⚠ ${who} wrote no handoff after 2 asks: its callout asks the person`,
          );
        else log(`  ⚠ rotation of ${who}: ${e.why}`);
      }
      logHandoffQueue(await handoffQueueTick(d), log);
      logExits(await exitTick(d), log);
      for (const id of await undoUnbegunRelaunches(d))
        log(
          `Agent ${id}: its relaunch never began; its handoff is back, so it can relaunch again`,
        );
    } catch (e) {
      log(`  ⚠ agents.rotate: ${(e as Error).message}`);
    } finally {
      looking = false;
    }
  };
  let trusting = false;
  const trust = async () => {
    if (trusting || hostRefreshing) return;
    trusting = true;
    try {
      await accountTick(d);
      for (const e of await trustTick(d))
        if (e.kind === "waiting")
          log(`Agent ${e.agent} in ${e.workspace}: ${TRUST_WAITING}`);
        else if (e.kind === "declined")
          log(`  ⚠ agent ${e.agent} in ${e.workspace}: ${TRUST_DECLINED}`);
    } catch (e) {
      log(`  ⚠ agents' folder-trust look: ${(e as Error).message}`);
    } finally {
      trusting = false;
    }
  };
  const mc = modeCheck(d, {
    log,
    onRestarted: (e) =>
      recordAction(null, { verb: "agents", detail: modeRestartDetail(e) }),
  });
  const pc = skillPackCheck(d, {
    log,
    onRestarted: (e) =>
      recordAction(null, { verb: "agents", detail: skillPackRestartDetail(e) }),
  });
  let checking = false;
  const modes = async () => {
    if (checking) return;
    checking = true;
    try {
      await mc.tick();
      await pc
        .tick()
        .catch((e: unknown) =>
          log(`  ⚠ agents' skill packs: ${(e as Error).message}`),
        );
    } catch (e) {
      log(`  ⚠ agents' modes: ${(e as Error).message}`);
    } finally {
      checking = false;
    }
  };
  applyModesNow = modes;
  let every = 30;
  try {
    every = agentsModeCheckSeconds();
  } catch (e) {
    log(`  ⚠ ${(e as Error).message}`);
  }
  setTimeout(() => {
    void restart()
      .then(prune)
      .then(() => {
        setInterval(() => void modes(), every * 1000).unref();
      });
  }, deps.delayMs ?? 2000).unref();
  setInterval(() => void prune(), PRUNE_EVERY_MS).unref();
  setInterval(() => void rotate(), ROTATION_TICK_MS).unref();
  let trustEvery = 5;
  try {
    trustEvery = agentsTrustCheckSeconds();
  } catch (e) {
    log(`  ⚠ ${(e as Error).message}`);
  }
  setInterval(() => void trust(), trustEvery * 1000).unref();
}

async function startUpdateRefresh(
  d: AgentsResolved,
  log: (line: string) => void,
): Promise<void> {
  try {
    const { refreshAfterUpdate, skippedAudit } =
      await import("./update-refresh.js");
    const { restartLive } = await import("./agent-config-routes.js");
    const { restartQueue } =
      await import("../ui/server/restart-queue-service.js");
    const { notificationDeps } =
      await import("../notifications/notification-service.js");
    const done = await refreshAfterUpdate(d, {
      live: await restartLive(),
      store: notificationDeps().store,
      slot: async (id) => {
        await restartQueue().add({ id, why: "tools", run: async () => true });
        return () => undefined;
      },
      onDone: (o) => {
        const what = `restart ${o.id} in ${o.workspace} (at its next idle), same conversation, for the update's tools`;
        recordAction(null, {
          verb: "agents",
          detail: what,
          ...(o.outcome === "restarted"
            ? {}
            : { outcome: "refused" as const, reason: o.outcome }),
        });
        log(`${what}: ${o.outcome}`);
      },
    });
    for (const k of skippedAudit(done.plan)) {
      recordAction(null, {
        verb: "agents",
        detail: k.detail,
        outcome: "refused" as const,
        reason: k.reason,
      });
      log(`${k.detail}: ${k.reason}`);
    }
  } catch (e) {
    log(`  ⚠ agents.restart_after_update: ${(e as Error).message}`);
  }
}

export let applyModesNow: () => Promise<void> = async () => undefined;

function logHandoffQueue(
  events: HandoffQueueEvent[],
  log: (line: string) => void,
): void {
  for (const e of events) {
    const who = `${e.agent} in ${e.workspace}`;
    if (e.kind === "fired") {
      const what = `ask ${who} for its queued handoff${e.relaunch ? ", then relaunch" : ""}: its turn ended`;
      recordAction(null, { verb: "agents", detail: what });
      log(`Asked ${who} for its queued handoff: its turn ended`);
    } else if (e.kind === "expired")
      log(`  ⚠ ${who}'s queued handoff expired: its turn didn't end in time`);
    else if (e.kind === "dropped")
      log(`Dropped ${who}'s queued handoff: it isn't running`);
    else log(`  ⚠ queued handoff of ${who}: ${e.why}`);
  }
}

function logExits(events: ExitEvent[], log: (line: string) => void): void {
  for (const e of events) {
    const who = `${e.agent} in ${e.workspace}`;
    if (e.kind === "resumed" || e.kind === "relaunched")
      log(
        `Agent ${who} ended without Den asking (exit ${e.code}); ${e.kind === "relaunched" ? "relaunched from its handoff" : "resumed"}`,
      );
    else if (e.kind === "left")
      log(
        `  ⚠ agent ${who} ended without Den asking (exit ${e.code}): ${e.why}`,
      );
    else log(`Agent ${who} quit by itself (exit 0)`);
  }
}
