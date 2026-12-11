import {
  expectedStart,
  loadHold,
  memoryHold,
  swapHold,
  passesSwapHold,
  type SwapHold,
  overrun,
  priorityIds,
  queueEnd,
  queueMinOf,
  yieldedTo,
  type EstimateSource,
  type MachineReading,
} from "./rules.js";
import { boxEndpoints, boxSkipReason, type GateBox } from "./boxes.js";
import { classOf, windowHeld } from "./classes.js";
import { vmOvercommit } from "./vms.js";
import type { GateStore } from "./store.js";

export interface GateSlotView {
  id: string;
  kind: "browser" | "cpu";
  who: string;
  label: string;
  granted: boolean;
  estimate: { minutes: number; from: EstimateSource };
  expected: { minutes: number; from: EstimateSource };
  padded?: boolean;
  agent: boolean;
  actor?: string;
  runner?: string;
  claimBy?: string;
  box?: string;
  machine?: string;
  hostWhy?: string;
  where?: string;
  skips?: { box: string; reason: string }[];
  browserEndpoint?: string;
  grantedAt?: string;
  expectedEnd?: string;
  overrun?: boolean;
  askedAt?: string;
  expectedStart?: string;
  priority?: { reason: string; holds: boolean };
  yieldedTo?: string[];
  class?: string;
  window?: string;
  loadHold?: {
    load: number;
    limit: number;
    why: "release" | "cores";
    perCore?: number;
    cores?: number;
  };
  memoryHold?: { free: number | null; limit: number; unavailable?: true };
  swapHold?: {
    usedGb: number | null;
    limitGb: number;
    cause?: SwapHold["cause"];
    grewGb?: number;
    windowSeconds?: number;
    unavailable?: true;
  };
  startHold?: { load: number; limit: number; since: string };
}

export interface GateLeftoverView {
  at: string;
  id: string;
  label: string;
  cmd: string;
  count: number;
  reason: string;
}

export interface GateBoxView {
  name: string;
  slots: number;
  held: number;
  state:
    | "open"
    | "held"
    | "unreachable"
    | "low"
    | "unknown"
    | "unchecked"
    | "off"
    | "window";
  reason?: string;
  checkedAt?: string;
  playwrightVersions?: string[];
  window?: string;
  opens?: string;
  opensAt?: string;
}

export function boxOffWords(b: GateBoxView): string | undefined {
  if (b.state === "off") return "turned off";
  if (b.state === "window") return `outside its window (opens ${b.opens})`;
  return undefined;
}

const versionsOf = (b: GateBox) => {
  const vs = boxEndpoints(b)
    .map((x) => x.version)
    .filter((v): v is string => !!v);
  return vs.length ? { playwrightVersions: vs } : {};
};

export function gateBoxesView(
  store: GateStore,
  slots: { box?: string; granted: boolean }[],
): GateBoxView[] {
  const states = store.boxStates();
  const off = store.boxesOff();
  return store.boxes().map((b) => {
    const st = states[b.name];
    const o = off[b.name];
    const base = {
      name: b.name,
      slots: b.browser_slots,
      held: slots.filter((s) => s.granted && s.box === b.name).length,
      ...(b.window ? { window: b.window } : {}),
    };
    if (o)
      return o.why === "off"
        ? { ...base, state: "off" as const }
        : {
            ...base,
            state: "window" as const,
            opens: o.opens,
            opensAt: new Date(o.opensAt).toISOString(),
          };
    return {
      ...base,
      state: st?.state ?? "unchecked",
      ...(st?.reason ? { reason: st.reason } : {}),
      ...(st?.at ? { checkedAt: st.at } : {}),
      ...versionsOf(b),
    };
  });
}

export function gateView(
  store: GateStore,
  now = Date.now(),
  o: { vmsNow?: boolean } = {},
) {
  const all = store.list();
  const settings = store.settings();
  const pri = priorityIds(all, settings);
  const boxes = store.boxes();
  const skipsOf = (e: (typeof all)[number]) => {
    if (e.grantedAt || !e.where) return [];
    return boxes
      .filter((b) => e.where === "any" || e.where === b.name)
      .map((b) => ({
        box: b.name,
        reason:
          e.onlyBoxes && !e.onlyBoxes.includes(b.name)
            ? "it declares no Playwright version: a run takes it only with --box"
            : boxSkipReason(e, b),
      }))
      .filter((x) => x.reason);
  };
  const held = windowHeld(all, settings.classes, now);
  const hold = loadHold(all, settings, store.load(), store.cores());
  const freeMem = store.freeMemory();
  const memHold = memoryHold(all, settings, freeMem);
  const swapGb = store.swapUsedGb();
  const swHold = swapHold(all, settings, swapGb, {
    free: freeMem,
    grewGb: store.swapGrewGb(swapGb),
  });
  const slots: GateSlotView[] = all.map((e) => ({
    id: e.id,
    kind: e.kind,
    who: e.who,
    label: e.label,
    granted: !!e.grantedAt,
    estimate: { minutes: e.estimateMin, from: e.estimateFrom ?? "given" },
    expected: {
      minutes: queueMinOf(e),
      from: e.expectedFrom ?? e.estimateFrom ?? "given",
    },
    ...(e.padded ? { padded: true } : {}),
    agent: e.agent === true,
    ...(e.actor ? { actor: e.actor } : {}),
    ...(e.remote ? { runner: e.remote.runner } : {}),
    ...(e.mcp?.claimBy ? { claimBy: e.mcp.claimBy } : {}),
    ...(e.box ? { box: e.box } : {}),
    ...(e.grantedAt && e.kind === "browser"
      ? { machine: e.box ?? "local" }
      : {}),
    ...(e.hostWhy ? { hostWhy: e.hostWhy } : {}),
    ...(!e.grantedAt && e.where ? { where: e.where } : {}),
    ...(skipsOf(e).length ? { skips: skipsOf(e) } : {}),
    ...(e.browserEndpoint ? { browserEndpoint: e.browserEndpoint } : {}),
    ...(e.priority
      ? { priority: { reason: e.priority.reason, holds: pri.has(e.id) } }
      : {}),
    ...(yieldedTo(e, all).length ? { yieldedTo: yieldedTo(e, all) } : {}),
    ...(settings.classes ? { class: classOf(e, settings.classes) } : {}),
    ...(held.has(e.id) ? { window: held.get(e.id)!.text } : {}),
    ...(hold && !e.grantedAt && e.kind === "cpu" && !e.priority
      ? {
          loadHold: {
            ...hold,
            load: Math.round(hold.load * 10) / 10,
          },
        }
      : {}),
    ...(e.grantedAt && e.startHold ? { startHold: e.startHold } : {}),
    ...(memHold &&
    !e.grantedAt &&
    (!e.where || e.where === "local" || e.where === "any")
      ? {
          memoryHold: memHold.unavailable
            ? { free: null, limit: memHold.limit, unavailable: true as const }
            : { free: Math.round(memHold.free), limit: memHold.limit },
        }
      : {}),
    ...(swHold &&
    !e.grantedAt &&
    !passesSwapHold(e, swHold) &&
    (!e.where || e.where === "local" || e.where === "any")
      ? {
          swapHold: swHold.unavailable
            ? {
                usedGb: null,
                limitGb: swHold.limitGb,
                unavailable: true as const,
              }
            : {
                usedGb: swHold.usedGb,
                limitGb: swHold.limitGb,
                cause: swHold.cause,
                ...(swHold.cause === "growing"
                  ? {
                      grewGb: swHold.grewGb,
                      windowSeconds: swHold.windowSeconds,
                    }
                  : {}),
              },
        }
      : {}),
    ...(e.grantedAt
      ? {
          grantedAt: e.grantedAt,
          expectedEnd: new Date(queueEnd(e)).toISOString(),
          overrun: overrun(e, settings, now),
        }
      : {
          askedAt: e.askedAt,
          expectedStart: new Date(
            expectedStart(all, e.id, now, settings),
          ).toISOString(),
        }),
  }));
  const leftovers: GateLeftoverView[] = store
    .stoppedLeftovers(now - 60 * 60_000)
    .filter((r) => r.signal !== "KILL")
    .map((r) => ({
      at: r.at,
      id: r.id,
      label: r.label,
      cmd: r.cmd ?? "",
      count: r.count ?? 0,
      reason: r.reason ?? "ended",
    }));
  return {
    settings,
    slots,
    boxes: gateBoxesView(store, slots),
    leftovers,
    outsideToday: store.outsideToday(),
    machine: machineView(store, freeMem, swapGb, !!o.vmsNow),
    removed: removedView(store, now),
  };
}

export interface GateMachineView {
  notMeasured?: true;
  unavailable?: true;
  freeMemory?: number;
  swapUsedGb?: number;
  ramBytes?: number;
  share?: number;
  promisedBytes?: number;
  over?: boolean;
  vms?: { runtime: string; name: string; memBytes: number; cpus: number }[];
  notCounted?: string[];
}

function machineView(
  store: GateStore,
  freeMem: MachineReading,
  swapGb: MachineReading,
  now: boolean,
): GateMachineView {
  const known = (v: MachineReading): v is number =>
    v !== null && Number.isFinite(v);
  const out: GateMachineView = {
    ...(freeMem === null && swapGb === null
      ? { notMeasured: true as const }
      : {}),
    ...((freeMem !== null && !known(freeMem)) ||
    (swapGb !== null && !known(swapGb))
      ? { unavailable: true as const }
      : {}),
    ...(known(freeMem) ? { freeMemory: Math.round(freeMem) } : {}),
    ...(known(swapGb) && swapGb > 0 ? { swapUsedGb: swapGb } : {}),
  };
  const r = now ? store.vmsNow() : store.vms();
  if (!r) return out;
  const o = vmOvercommit(r.vms, r.ramBytes, r.share);
  return {
    ...out,
    ramBytes: r.ramBytes,
    share: r.share,
    promisedBytes: o.promised,
    over: o.over,
    vms: r.vms
      .filter((v) => v.running)
      .map((v) => ({
        runtime: v.runtime,
        name: v.name,
        memBytes: v.memBytes,
        cpus: v.cpus,
      })),
    notCounted: r.notCounted,
  };
}

const REMOVED_SHOWN_MS = 24 * 60 * 60 * 1000;

export function removedView(store: GateStore, now = Date.now()) {
  return store
    .events()
    .filter(
      (r) =>
        r.event === "containers-removed" &&
        now - Date.parse(r.at) <= REMOVED_SHOWN_MS,
    )
    .slice(-20)
    .map((r) => ({
      at: r.at,
      id: r.id,
      kind: r.kind,
      label: r.label,
      count: r.count ?? 0,
      images: r.images ?? [],
    }));
}
