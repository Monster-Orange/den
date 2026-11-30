import { execFile } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { gateDir, gateLocked, type GateStore } from "./store.js";

export const EPHEMERAL_LABEL = "den.ephemeral";
export const RUN_LABEL = "den.gate.run";
export const STORE_LABEL = "den.gate.store";
export const GATE_STORE_ENV = "DEN_GATE_STORE";
export const CHECKOUT_LABEL = "den.gate.checkout";
export const GATE_CHECKOUT_ENV = "DEN_GATE_CHECKOUT";

const TAG = /^[0-9a-f]{12}$/;

export function checkoutOf(dir: string): string {
  let d = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(d, ".git"))) return d;
    const up = path.dirname(d);
    if (up === d) return path.resolve(dir);
    d = up;
  }
}

export const checkoutTag = (dir: string): string =>
  createHash("sha256").update(path.resolve(dir)).digest("hex").slice(0, 12);

export const storeTag = (dir: string): string =>
  createHash("sha256").update(path.resolve(dir)).digest("hex").slice(0, 12);

const SLOT_ID = /^[a-z]+-[0-9a-f]{6,32}$/;

export type Docker = (args: string[]) => Promise<{ code: number; out: string }>;

export interface Throwaway {
  id: string;
  image: string;
  run: string | null;
  store: string | null;
  mode?: "remove" | "stop";
  state?: string;
  checkout?: string | null;
  created: string;
}

export interface Removed {
  count: number;
  images: string[];
}

const storeOf = (env: NodeJS.ProcessEnv): string => {
  const given = env[GATE_STORE_ENV]?.trim();
  return given && /^[0-9a-f]{12}$/.test(given) ? given : storeTag(gateDir(env));
};

export function ephemeralLabels(
  env: NodeJS.ProcessEnv,
  o: { keep?: boolean } = {},
): string[] {
  const run = env.DEN_GATE_SLOT;
  const inRun = !!run && SLOT_ID.test(run);
  const checkout = env[GATE_CHECKOUT_ENV]?.trim();
  return [
    "--label",
    `${EPHEMERAL_LABEL}=${o.keep ? "stop" : "1"}`,
    ...(inRun
      ? [
          "--label",
          `${RUN_LABEL}=${run}`,
          "--label",
          `${STORE_LABEL}=${storeOf(env)}`,
        ]
      : []),
    ...(o.keep && inRun && checkout && TAG.test(checkout)
      ? ["--label", `${CHECKOUT_LABEL}=${checkout}`]
      : []),
  ];
}

export function realDocker(timeoutMs = 5_000): Docker {
  return (args) =>
    new Promise((resolve) => {
      execFile(
        "docker",
        args,
        { timeout: timeoutMs, maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          const code =
            err && typeof (err as { code?: unknown }).code === "number"
              ? ((err as { code: number }).code as number)
              : err
                ? 127
                : 0;
          resolve({ code, out: String(stdout ?? "") });
        },
      );
    });
}

const FORMAT = `{{.ID}}\t{{.Image}}\t{{.Label "${RUN_LABEL}"}}\t{{.CreatedAt}}\t{{.Label "${STORE_LABEL}"}}\t{{.Label "${EPHEMERAL_LABEL}"}}\t{{.State}}\t{{.Label "${CHECKOUT_LABEL}"}}`;

export async function listThrowaway(
  docker: Docker,
  run?: string,
): Promise<Throwaway[] | null> {
  if (run !== undefined && !SLOT_ID.test(run)) return [];
  const args = ["ps", "-a", "--filter", `label=${EPHEMERAL_LABEL}`];
  if (run !== undefined) args.push("--filter", `label=${RUN_LABEL}=${run}`);
  args.push("--format", FORMAT);
  let r: { code: number; out: string };
  try {
    r = await docker(args);
  } catch {
    return null;
  }
  if (r.code !== 0) return null;
  return (
    r.out
      .split("\n")
      .map((l) => l.split("\t"))
      .filter((p) => p[0])
      .filter((p) => p[5] === "1" || p[5] === "stop")
      .map(([id, image, label, created, store, mode, state, checkout]) => ({
        id: id!,
        image: image ?? "",
        run: label && SLOT_ID.test(label) ? label : null,
        created: created ?? "",
        store: store && TAG.test(store) ? store : null,
        mode: mode === "1" ? ("remove" as const) : ("stop" as const),
        state: state ?? "",
        checkout: checkout && TAG.test(checkout) ? checkout : null,
      }))
  );
}

async function removeAll(docker: Docker, boxes: Throwaway[]): Promise<Removed> {
  if (!boxes.length) return { count: 0, images: [] };
  try {
    const r = await docker(["rm", "-f", ...boxes.map((b) => b.id)]);
    if (r.code !== 0) return { count: 0, images: [] };
  } catch {
    return { count: 0, images: [] };
  }
  const images = [...new Set(boxes.map((b) => b.image.slice(0, 200)))]
    .filter(Boolean)
    .sort()
    .slice(0, 10);
  return { count: boxes.length, images };
}

async function stopAll(docker: Docker, boxes: Throwaway[]): Promise<Removed> {
  if (!boxes.length) return { count: 0, images: [] };
  try {
    const r = await docker(["stop", ...boxes.map((b) => b.id)]);
    if (r.code !== 0) return { count: 0, images: [] };
  } catch {
    return { count: 0, images: [] };
  }
  const images = [...new Set(boxes.map((b) => b.image.slice(0, 200)))]
    .filter(Boolean)
    .sort()
    .slice(0, 10);
  return { count: boxes.length, images };
}

async function startedAt(
  docker: Docker,
  ids: string[],
): Promise<Map<string, number> | null> {
  let r: { code: number; out: string };
  try {
    r = await docker(["inspect", "-f", "{{.Id}} {{.State.StartedAt}}", ...ids]);
  } catch {
    return null;
  }
  if (r.code !== 0) return null;
  const full = new Map<string, number>();
  for (const line of r.out.split("\n")) {
    const [id, at] = line.trim().split(" ");
    const t = Date.parse((at ?? "").replace(/(\.\d{3})\d+/, "$1"));
    if (id && Number.isFinite(t)) full.set(id, t);
  }
  const out = new Map<string, number>();
  for (const id of ids)
    for (const [f, t] of full) if (f.startsWith(id)) out.set(id, t);
  return out;
}

async function leftByRuns(
  store: GateStore,
  docker: Docker,
  boxes: Throwaway[],
): Promise<Throwaway[]> {
  if (!boxes.length) return [];
  const started = await startedAt(
    docker,
    boxes.map((b) => b.id),
  );
  if (!started) return [];
  return boxes.filter((b) => {
    const end = store.lastEndFor(b.checkout!);
    const t = started.get(b.id);
    return end !== null && t !== undefined && t < end;
  });
}

const keptRunning = (b: Throwaway, tag: string) =>
  b.mode === "stop" && b.state === "running" && b.store === tag && !!b.checkout;

export async function cleanRun(
  store: GateStore,
  id: string,
  docker: Docker,
  checkout?: string,
): Promise<Removed> {
  const tag = storeTag(store.dir);
  const boxes = (await listThrowaway(docker, id)) ?? [];
  const r = await removeAll(
    docker,
    boxes.filter((b) => b.mode !== "stop" && b.run === id && b.store === tag),
  );
  if (r.count) await gateLocked(() => store.noteContainersRemoved(id, r));
  if (checkout && TAG.test(checkout))
    await stopCheckout(store, docker, checkout);
  return r;
}

async function stopCheckout(
  store: GateStore,
  docker: Docker,
  checkout: string,
): Promise<void> {
  const live = await gateLocked(() => store.liveSlots());
  if (!live || live.some((e) => e.checkout === checkout)) return;
  const tag = storeTag(store.dir);
  const all = (await listThrowaway(docker)) ?? [];
  await stopAll(
    docker,
    await leftByRuns(
      store,
      docker,
      all.filter((b) => keptRunning(b, tag) && b.checkout === checkout),
    ),
  );
}

export const CONFIRM_MS = 60_000;

export async function sweepThrowaway(
  store: GateStore,
  docker: Docker,
  seen: Map<string, number>,
  now: number,
  confirmMs = CONFIRM_MS,
): Promise<Swept[] | null> {
  const boxes = await listThrowaway(docker);
  if (boxes === null) return null;
  const slots = await gateLocked(() => store.liveSlots());
  if (slots === null) return [];
  const live = new Set(slots.map((e) => e.id));
  const busy = new Set(slots.flatMap((e) => (e.checkout ? [e.checkout] : [])));
  const tag = storeTag(store.dir);
  const orphans = boxes.filter(
    (b) => b.mode !== "stop" && b.run && b.store === tag && !live.has(b.run),
  );
  const idle = boxes.filter(
    (b) => keptRunning(b, tag) && !busy.has(b.checkout!),
  );
  const orphanIds = new Set([...orphans, ...idle].map((b) => b.id));
  for (const id of [...seen.keys()]) if (!orphanIds.has(id)) seen.delete(id);
  const byRun = new Map<string, Throwaway[]>();
  for (const b of orphans) {
    const first = seen.get(b.id);
    if (first === undefined) {
      seen.set(b.id, now);
      continue;
    }
    if (now - first < confirmMs) continue;
    byRun.set(b.run!, [...(byRun.get(b.run!) ?? []), b]);
  }
  const out: Swept[] = [];
  for (const [id, list] of byRun) {
    const r = await removeAll(docker, list);
    for (const b of list) seen.delete(b.id);
    if (!r.count) continue;
    await gateLocked(() => store.noteContainersRemoved(id, r));
    out.push({ id, ...r });
  }
  const byCheckout = new Map<string, Throwaway[]>();
  for (const b of idle) {
    const first = seen.get(b.id);
    if (first === undefined) {
      seen.set(b.id, now);
      continue;
    }
    if (now - first < confirmMs) continue;
    byCheckout.set(b.checkout!, [...(byCheckout.get(b.checkout!) ?? []), b]);
  }
  for (const [checkout, list] of byCheckout) {
    const r = await stopAll(docker, await leftByRuns(store, docker, list));
    for (const b of list) seen.delete(b.id);
    if (r.count) out.push({ id: checkout, ...r, stopped: true });
  }
  return out;
}

export type Swept = { id: string; stopped?: true } & Removed;

export interface SweeperTiming {
  fallbackMs: number;
  backoffMs: number;
  backoffMaxMs: number;
}

export const SWEEPER_TIMING: SweeperTiming = {
  fallbackMs: 10 * 60_000,
  backoffMs: 30_000,
  backoffMaxMs: 10 * 60_000,
};

export class ThrowawaySweeper {
  private seen = new Map<string, number>();
  private nextFallback = 0;
  private holdUntil = 0;
  private failures = 0;
  private busy = false;

  constructor(
    private readonly store: () => GateStore,
    private readonly docker: Docker,
    private readonly now: () => number = Date.now,
    private readonly timing: SweeperTiming = SWEEPER_TIMING,
  ) {}

  due(ended: boolean): boolean {
    const t = this.now();
    if (this.busy || t < this.holdUntil) return false;
    if (ended || t >= this.nextFallback) return true;
    for (const first of this.seen.values())
      if (t - first >= CONFIRM_MS) return true;
    return false;
  }

  async tick(ended: boolean): Promise<Swept[]> {
    if (!this.due(ended)) return [];
    this.busy = true;
    try {
      const t = this.now();
      const r = await sweepThrowaway(this.store(), this.docker, this.seen, t);
      if (r === null) {
        this.failures++;
        this.holdUntil =
          t +
          Math.min(
            this.timing.backoffMaxMs,
            this.timing.backoffMs * 2 ** (this.failures - 1),
          );
        return [];
      }
      this.failures = 0;
      this.nextFallback = t + this.timing.fallbackMs;
      return r;
    } finally {
      this.busy = false;
    }
  }
}
