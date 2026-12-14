import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import {
  asFiltered,
  asPerson,
  loginEnvReady,
} from "../../shared/process/login-env.js";
import type { RestartQueue } from "../../shared/agents/restart-queue.js";
import { readUserConfig, type UserConfig } from "../../shared/den-config.js";
import {
  processGroupState,
  type GroupState,
  type RecordedProcessGroup,
} from "../../shared/process/process-group.js";
import {
  groupOf,
  isDaemonVerifiablyDead,
  type DaemonRecord,
} from "./service-runner.js";

export type PrunedWhy = "unresolved" | "stale" | "dead";

export function servicesRestoreWaitSeconds(
  read: () => UserConfig = readUserConfig,
): number {
  const v = read().services?.restore_wait_seconds;
  if (v === undefined || v === null) return 300;
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  throw new Error(
    `services.restore_wait_seconds must be a number, at least 0 (user.yml; got ${JSON.stringify(v)})`,
  );
}

export function servicesRestoreOnBoot(
  read: () => UserConfig = readUserConfig,
): boolean {
  const v = read().services?.restore_on_boot;
  if (v === undefined || v === null) return true;
  if (typeof v === "boolean") return v;
  throw new Error(
    `services.restore_on_boot must be true or false (user.yml; got ${JSON.stringify(v)})`,
  );
}

export async function servicesToRestore(
  before: readonly DaemonRecord[],
  opts: {
    pruned?: ReadonlyMap<string, PrunedWhy>;
    running: Set<string> | null;
    groupState?: (g: RecordedProcessGroup) => Promise<GroupState | null>;
  },
): Promise<Map<string, string[]>> {
  const groupState = opts.groupState ?? processGroupState;
  const plan = new Map<string, string[]>();
  for (const d of before) {
    const why = opts.pruned?.get(d.address);
    if (why === "stale" || why === "unresolved") continue;
    let down = isDaemonVerifiablyDead(d, opts.running);
    if (!down && typeof d.pgid === "number" && d.pgidStartedAt) {
      const st = await groupState(
        groupOf({ ...d, pgid: d.pgid, pgidStartedAt: d.pgidStartedAt }),
      );
      down = !!st && st.state !== "ours";
    }
    if (!down) continue;
    for (const ws of d.workspaces ?? []) {
      const list = plan.get(ws) ?? [];
      if (!list.includes(d.address)) list.push(d.address);
      plan.set(ws, list);
    }
  }
  return plan;
}

export function machineBootedAt(
  uptimeSeconds: () => number = os.uptime,
  now: number = Date.now(),
): number | null {
  try {
    const up = uptimeSeconds();
    return Number.isFinite(up) && up > 0 ? now - up * 1000 : null;
  } catch {
    return null;
  }
}

export function mayStillBeUp(
  records: readonly DaemonRecord[],
  o: {
    bootedAt: number | null;
    pruned?: ReadonlyMap<string, PrunedWhy>;
    running: Set<string> | null;
    hidden?: (d: DaemonRecord) => boolean;
  },
): (address: string) => boolean {
  return (address) => {
    const d = records.find((r) => r.address === address);
    if (!d || o.bootedAt === null) return false;
    if (o.pruned?.has(address)) return false;
    if (!(new Date(d.startedAt).getTime() >= o.bootedAt)) return false;
    if (o.hidden?.(d)) return false;
    return !isDaemonVerifiablyDead(d, o.running);
  };
}

export function shouldWaitForContainers(
  records: readonly DaemonRecord[],
  o: { runtime: boolean },
): boolean {
  return o.runtime || records.some((d) => (d.containers?.length ?? 0) > 0);
}

export async function containerRuntimeOnPath(
  pathVar: string = process.env.PATH ?? "",
): Promise<boolean> {
  for (const dir of pathVar.split(path.delimiter)) {
    if (!dir) continue;
    try {
      await fs.promises.access(path.join(dir, "docker"), fs.constants.X_OK);
      return true;
    } catch {
      /* empty */
    }
  }
  return false;
}

export function containerListingOnceReady(d: {
  dockerNames: () => Promise<string[] | null>;
  bases: () => Promise<Set<string> | null>;
}): () => Promise<Set<string> | null> {
  return async () => {
    if ((await d.dockerNames()) === null) return null;
    return (await d.bases()) ?? new Set<string>();
  };
}

export async function waitForContainers(
  seconds: number,
  list: () => Promise<Set<string> | null>,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((r) => setTimeout(r, ms)),
  everyMs = 5000,
): Promise<Set<string> | null> {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const r = await list().catch(() => null);
    if (r || Date.now() >= until) return r;
    await sleep(everyMs);
  }
}

export interface RestoreResult {
  restored: string[];
  failed: { workspace: string; why: string }[];
  skipped: string[];
  brought: string[];
  failedServices: { address: string; why: string }[];
}

export type RestoreLogLevel = "lifecycle" | "warn";

export type HealthVerdict = "ok" | "error" | null;

export async function restoreServicesOnBoot(
  plan: ReadonlyMap<string, string[]>,
  deps: {
    enabled: boolean;
    isActive: (workspace: string) => boolean;
    forget: (address: string) => void;
    exec: (workspace: string, addresses: string[]) => Promise<number>;
    log: (line: string, level?: RestoreLogLevel) => void;
    stillDown?: (workspace: string, addresses: string[]) => Promise<string[]>;
    health?: (workspace: string, address: string) => Promise<HealthVerdict>;
    mayBeUp?: (address: string) => boolean;
    tries?: number;
    settleMs?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<RestoreResult> {
  await loginEnvReady();
  const out: RestoreResult = {
    restored: [],
    failed: [],
    skipped: [],
    brought: [],
    failedServices: [],
  };
  if (!deps.enabled || plan.size === 0) return out;
  const forgotten = new Set<string>();
  for (const [ws, addrs] of plan) {
    if (!deps.isActive(ws)) {
      out.skipped.push(ws);
      deps.log(
        `Not restored (project ${ws} is no longer active): ${addrs.join(", ")}`,
      );
      continue;
    }
    const tries = Math.max(1, deps.tries ?? 3);
    const sleep =
      deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    const fail = (list: string[], why: string) => {
      if (list.length === 0) return;
      for (const a of list) out.failedServices.push({ address: a, why });
      deps.log(
        `  ⚠ ${ws}: not brought back (${why}): ${list.join(", ")}`,
        "warn",
      );
    };
    const verdicts = async (list: string[]) => {
      const v = new Map<string, HealthVerdict>();
      if (!deps.health) return v;
      const got = await Promise.all(
        list.map((a) => deps.health!(ws, a).catch(() => null)),
      );
      list.forEach((a, i) => v.set(a, got[i] ?? null));
      return v;
    };
    try {
      const before = await verdicts(
        addrs.filter((a) => deps.mayBeUp?.(a) === true),
      );
      let todo = addrs.filter((a) => before.get(a) !== "ok");
      const leftUp = addrs.filter((a) => !todo.includes(a));
      if (leftUp.length)
        deps.log(`Still up after the restart: ${ws}: ${leftUp.join(", ")}`);
      for (let t = 1; todo.length > 0; t++) {
        for (const a of todo)
          if (!forgotten.has(a)) {
            forgotten.add(a);
            deps.forget(a);
          }
        const code = await deps.exec(ws, todo);
        if (code !== 0) {
          out.failed.push({ workspace: ws, why: `exit ${code}` });
          fail(todo, `exit ${code}`);
          break;
        }
        let down: string[] = [];
        let checked = new Map<string, HealthVerdict>();
        if (deps.stillDown) {
          await sleep(deps.settleMs ?? 30_000);
          const [d, v] = await Promise.all([
            deps.stillDown(ws, todo),
            verdicts(todo),
          ]);
          checked = v;
          down = d.filter((a) => checked.get(a) !== "ok");
        }
        const up = todo.filter((a) => !down.includes(a));
        out.brought.push(...up);
        if (up.length)
          deps.log(`Restored after the restart: ${ws}: ${up.join(", ")}`);
        if (down.length === 0) {
          out.restored.push(ws);
          break;
        }
        if (t >= tries) {
          const why = `stopped again after it started (${tries} tries)`;
          const unhealthy = down.filter((a) => checked.get(a) === "error");
          out.failed.push({ workspace: ws, why });
          fail(
            down.filter((a) => !unhealthy.includes(a)),
            why,
          );
          fail(
            unhealthy,
            `its health check failed after it started (${tries} tries)`,
          );
          break;
        }
        deps.log(
          `${ws}: stopped again after it started, trying again (${t + 1} of ${tries}): ${down.join(", ")}`,
        );
        for (const a of down) forgotten.delete(a);
        todo = down;
      }
    } catch (e) {
      const why = (e as Error)?.message ?? String(e);
      out.failed.push({ workspace: ws, why });
      fail(addrs, why);
    }
  }
  return out;
}

export function restoreSummary(
  r: Pick<RestoreResult, "brought" | "failedServices">,
): { count: number; text: string } | null {
  const n = r.brought.length;
  if (n === 0 && r.failedServices.length === 0) return null;
  let text = `Brought back ${n} service${n === 1 ? "" : "s"} after the restart.`;
  if (r.failedServices.length)
    text += ` Not brought back: ${r.failedServices
      .map((f) => `${f.address} (${f.why})`)
      .join(", ")}.`;
  return { count: n, text };
}

export async function stillDownOf(
  addresses: readonly string[],
  o: {
    records: readonly DaemonRecord[];
    running: Set<string> | null;
    groupState?: (g: RecordedProcessGroup) => Promise<GroupState | null>;
  },
): Promise<string[]> {
  const mine = o.records.filter((r) => addresses.includes(r.address));
  const plan = await servicesToRestore(mine, {
    running: o.running,
    groupState: o.groupState,
  });
  const judgedDown = new Set([...plan.values()].flat());
  for (const r of mine)
    if (!(r.workspaces ?? []).length) {
      const p = await servicesToRestore([{ ...r, workspaces: ["-"] }], {
        running: o.running,
        groupState: o.groupState,
      });
      if (p.size) judgedDown.add(r.address);
    }
  return addresses.filter(
    (a) => !mine.some((r) => r.address === a) || judgedDown.has(a),
  );
}

export const LAST_RESTORE_FILE = "services-restore.json";

export interface LastRestore {
  at: string;
  brought: string[];
  failedServices: { address: string; why: string }[];
}

export function writeLastRestore(
  stateDir: string,
  r: Pick<RestoreResult, "brought" | "failedServices">,
  now: Date = new Date(),
): void {
  const body: LastRestore = {
    at: now.toISOString(),
    brought: r.brought,
    failedServices: r.failedServices,
  };
  writeFileAtomic(
    path.join(stateDir, LAST_RESTORE_FILE),
    JSON.stringify(body) + "\n",
    { mode: 0o600 },
  );
}

export function readLastRestore(stateDir: string): LastRestore | null {
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(stateDir, LAST_RESTORE_FILE), "utf8"),
    ) as Partial<LastRestore>;
    if (typeof v.at !== "string" || !Array.isArray(v.brought)) return null;
    return {
      at: v.at,
      brought: v.brought.filter((a): a is string => typeof a === "string"),
      failedServices: (Array.isArray(v.failedServices)
        ? v.failedServices
        : []
      ).filter(
        (f): f is { address: string; why: string } =>
          !!f && typeof f.address === "string" && typeof f.why === "string",
      ),
    };
  } catch {
    return null;
  }
}

export function restoreDoctorLine(o: {
  enabled: boolean;
  last: LastRestore | null;
}): string | null {
  if (!o.enabled)
    return "services.restore_on_boot is off: services that were up stay down after a restart.";
  const s = o.last ? restoreSummary(o.last) : null;
  return s && o.last
    ? `Services after the last restart (${o.last.at}): ${s.text}`
    : null;
}

export function runtimeMissingDoctorLine(o: {
  runtime: boolean;
  records: readonly Pick<DaemonRecord, "address" | "containers">[];
}): string | null {
  if (o.runtime) return null;
  const need = o.records
    .filter((d) => (d.containers?.length ?? 0) > 0)
    .map((d) => d.address);
  if (need.length === 0) return null;
  const one = need.length === 1;
  return (
    `No container runtime (docker) on PATH, but ${need.length} ` +
    `${one ? "service needs" : "services need"} one: ${need.join(", ")}. ` +
    `A restart can't bring ${one ? "it" : "them"} back until one is installed.`
  );
}

export function byStarter(
  records: readonly DaemonRecord[],
  exec: (workspace: string, addresses: string[]) => Promise<number>,
): (workspace: string, addresses: string[]) => Promise<number> {
  const person = new Set(
    records.filter((r) => r.startedBy === "person").map((r) => r.address),
  );
  return async (ws, addrs) => {
    const mine = addrs.filter((a) => person.has(a));
    const rest = addrs.filter((a) => !person.has(a));
    const first = mine.length > 0 ? await asPerson(() => exec(ws, mine)) : 0;
    const second = rest.length > 0 ? await asFiltered(() => exec(ws, rest)) : 0;
    return first || second;
  };
}

export function throughQueue(
  q: Pick<RestartQueue, "add">,
  exec: (workspace: string, addresses: string[]) => Promise<number>,
): (workspace: string, addresses: string[]) => Promise<number> {
  return async (ws, addrs) =>
    (await q.add({
      id: `service:${ws}`,
      why: "services",
      run: () => exec(ws, addrs),
    })) as number;
}
