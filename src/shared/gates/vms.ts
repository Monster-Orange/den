import { execFileSync } from "child_process";
import * as os from "os";

export interface VmReservation {
  runtime: "orbstack" | "docker";
  name: string;
  running: boolean;
  memBytes: number;
  cpus: number;
}

export interface VmReading {
  ramBytes: number;
  share: number;
  vms: VmReservation[];
  notCounted: string[];
}

const MIB = 1024 ** 2;

export function orbReservations(json: string): VmReservation[] | null {
  let list: unknown;
  try {
    list = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const out: VmReservation[] = [];
  for (const m of list as Record<string, unknown>[]) {
    const c = (m?.config ?? {}) as Record<string, unknown>;
    const mib = Number(c.memory_limit_mib);
    const cpus = Number(c.cpu_limit);
    if (typeof m?.name !== "string" || !(mib > 0)) continue;
    out.push({
      runtime: "orbstack",
      name: m.name,
      running: m.state === "running",
      memBytes: mib * MIB,
      cpus: cpus > 0 ? cpus : 0,
    });
  }
  return out;
}

export function vmOvercommit(
  vms: readonly VmReservation[],
  ramBytes: number,
  share: number,
): { promised: number; limit: number; over: boolean } {
  const promised = vms
    .filter((v) => v.running)
    .reduce((n, v) => n + v.memBytes, 0);
  const limit = Math.round(ramBytes * share);
  return { promised, limit, over: promised > limit };
}

type Exec = (cmd: string, args: string[]) => string;

const realExec: Exec = (cmd, args) =>
  execFileSync(cmd, args, {
    encoding: "utf-8",
    timeout: 5_000,
    stdio: ["ignore", "pipe", "ignore"],
  });

function has(exec: Exec, cmd: string): boolean {
  try {
    exec("/bin/sh", ["-c", `command -v ${cmd}`]);
    return true;
  } catch {
    return false;
  }
}

export function readVms(
  share: number,
  o: { exec?: Exec; ramBytes?: number } = {},
): VmReading {
  const exec = o.exec ?? realExec;
  const vms: VmReservation[] = [];
  const notCounted: string[] = [];
  let orb = false;
  if (has(exec, "orbctl")) {
    orb = true;
    let got: VmReservation[] | null = null;
    try {
      got = orbReservations(exec("orbctl", ["list", "-f", "json"]));
    } catch {
      got = null;
    }
    if (got) vms.push(...got);
    else notCounted.push("orbstack");
  }
  if (has(exec, "docker")) {
    try {
      const [mem, cpus, osName] = exec("docker", [
        "info",
        "--format",
        "{{.MemTotal}}\t{{.NCPU}}\t{{.OperatingSystem}}",
      ])
        .trim()
        .split("\t");
      const isOrb = /orbstack/i.test(osName ?? "");
      if (!(orb && isOrb) && Number(mem) > 0 && process.platform !== "linux")
        vms.push({
          runtime: "docker",
          name: osName || "docker",
          running: true,
          memBytes: Number(mem),
          cpus: Number(cpus) || 0,
        });
    } catch {
      notCounted.push("docker");
    }
  }
  return { ramBytes: o.ramBytes ?? os.totalmem(), share, vms, notCounted };
}

export async function readVmsAsync(share: number): Promise<VmReading> {
  const { execFile } = await import("child_process");
  const run = (cmd: string, args: string[]) =>
    new Promise<string>((resolve, reject) =>
      execFile(cmd, args, { encoding: "utf-8", timeout: 5_000 }, (err, out) =>
        err ? reject(err) : resolve(String(out)),
      ),
    );
  const outs = new Map<string, string | Error>();
  const key = (cmd: string, args: string[]) => [cmd, ...args].join("\0");
  const wanted: [string, string[]][] = [
    ["/bin/sh", ["-c", "command -v orbctl"]],
    ["/bin/sh", ["-c", "command -v docker"]],
    ["orbctl", ["list", "-f", "json"]],
    [
      "docker",
      ["info", "--format", "{{.MemTotal}}\t{{.NCPU}}\t{{.OperatingSystem}}"],
    ],
  ];
  await Promise.all(
    wanted.map(async ([c, a]) => {
      try {
        outs.set(key(c, a), await run(c, a));
      } catch (e) {
        outs.set(key(c, a), e as Error);
      }
    }),
  );
  return readVms(share, {
    exec: (c, a) => {
      const v = outs.get(key(c, a));
      if (v === undefined || v instanceof Error) throw v ?? new Error("unread");
      return v;
    },
  });
}

let vmCache: { at: number; share: number; value: VmReading } | undefined;
let vmReading: { at: number } | undefined;

export function resetVmCache(): void {
  vmCache = undefined;
  vmReading = undefined;
}

export function peekVms(
  share: number,
  read: (share: number) => Promise<VmReading> = readVmsAsync,
  now = Date.now(),
): VmReading | null {
  const fresh = vmCache && vmCache.share === share && now - vmCache.at < 30_000;
  const busy = vmReading && now - vmReading.at < 30_000;
  if (!fresh && !busy) {
    const started = { at: now };
    vmReading = started;
    void read(share)
      .then((value) => {
        vmCache = { at: now, share, value };
      })
      .catch(() => undefined)
      .finally(() => {
        if (vmReading === started && vmCache?.at === now) vmReading = undefined;
      });
  }
  return vmCache && vmCache.share === share ? vmCache.value : null;
}
