import * as fs from "fs";
import * as path from "path";
import type { SwapHold } from "./rules.js";
import { GATE_DEFAULTS } from "./rules.js";
import { writeFileAtomic } from "../shared/atomic-write.js";

type SwapKey =
  | "swap_hold_gb"
  | "swap_grow_gb"
  | "swap_grow_window_seconds"
  | "memory_reading_keep_seconds";

const gb1 = (bytes: number) => Math.round((bytes / 1024 ** 3) * 10) / 10;

export function swapGbFromSysctl(text: string): number {
  const m = /used\s*=\s*([\d.]+)([KMG])/.exec(text);
  if (!m) return NaN;
  const mult = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[m[2] as "K" | "M" | "G"];
  return gb1(Number(m[1]) * mult);
}

export function swapGbFromMeminfo(text: string): number {
  const kb = (k: string) => {
    const m = new RegExp(`^${k}:\\s+(\\d+)\\s*kB`, "m").exec(text);
    return m ? Number(m[1]) : NaN;
  };
  const total = kb("SwapTotal");
  const free = kb("SwapFree");
  return Number.isFinite(total) && Number.isFinite(free)
    ? gb1((total - free) * 1024)
    : NaN;
}

export function swapGrewGb(
  dir: string,
  now: number,
  windowSeconds: number,
  usedGb: number | null,
): number | undefined {
  if (usedGb === null || !Number.isFinite(usedGb)) return undefined;
  const windowMs = windowSeconds * 1000;
  const file = path.join(dir, "swap-samples.json");
  let seen: [number, number][] = [];
  try {
    seen = (JSON.parse(fs.readFileSync(file, "utf-8")) as typeof seen).filter(
      ([at]) => at <= now && now - at <= windowMs,
    );
  } catch {
    seen = [];
  }
  const low = Math.min(usedGb, ...seen.map(([, gb]) => gb));
  const last = seen.at(-1);
  if (!last || now - last[0] >= windowMs / 20 || usedGb < last[1]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      writeFileAtomic(file, JSON.stringify([...seen, [now, usedGb]]) + "\n");
    } catch (e) {
      void e;
    }
  }
  return Math.round((usedGb - low) * 10) / 10;
}

export function swapSettings(num: (key: SwapKey, fallback: number) => number) {
  return {
    swapHoldGb: num("swap_hold_gb", GATE_DEFAULTS.swapHoldGb),
    swapGrowGb: num("swap_grow_gb", GATE_DEFAULTS.swapGrowGb),
    swapGrowWindowSeconds: num(
      "swap_grow_window_seconds",
      GATE_DEFAULTS.swapGrowWindowSeconds,
    ),
    memoryReadingKeepSeconds: num(
      "memory_reading_keep_seconds",
      GATE_DEFAULTS.memoryReadingKeepSeconds,
    ),
  };
}

export const SWAP_FLAGS = [
  ["--swap-hold-gb", "swap_hold_gb"],
  ["--swap-grow-gb", "swap_grow_gb"],
  ["--swap-grow-window-seconds", "swap_grow_window_seconds"],
] as const;

export function swapSlot(
  e: { grantedAt?: string; where?: string },
  h: SwapHold | undefined,
) {
  const here = !e.where || e.where === "local" || e.where === "any";
  if (!h || e.grantedAt || !here) return {};
  const { usedGb, limitGb, cause, grewGb, windowSeconds } = h;
  if (h.unavailable)
    return {
      swapHold: { usedGb: null, limitGb, unavailable: true as const },
    };
  return {
    swapHold: {
      usedGb,
      limitGb,
      cause,
      ...(cause === "growing" ? { grewGb, windowSeconds } : {}),
    },
  };
}

export function swapHoldWords(h: SwapHold): string {
  if (h.unavailable) return memoryUnavailableHoldWords();
  const why =
    h.cause === "growing"
      ? ` and it grew ${h.grewGb} GB in ${h.windowSeconds} s`
      : h.cause === "memory-low"
        ? " and free memory is under the minimum"
        : "";
  return `waiting: this machine has ${h.usedGb} GB of swap in use, over ${h.limitGb} GB,${why} while another run here is going; it starts once that eases or that run ends (test boxes still take runs)`;
}

export function memoryUnavailableHoldWords(): string {
  return "waiting: memory reading unavailable (this machine's free memory or swap couldn't be read), while another run here is going; it starts once a reading comes back or that run ends (test boxes still take runs)";
}
