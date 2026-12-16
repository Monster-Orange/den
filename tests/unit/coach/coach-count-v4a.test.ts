import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

type G = Record<string, unknown>;
const g = globalThis as unknown as G;
const KEYS = ["window", "document", "localStorage", "fetch"];
let saved: G = {};
let counts: number[] = [];
let store: Record<string, string> = {};

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, g[k]]));
  counts = [];
  store = {};
  g.window = {
    denShell: {
      setState: (s: { coachNew: number }) => void counts.push(s.coachNew),
    },
  };
  g.document = { hidden: false };
  g.localStorage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => void (store[k] = v),
  };
});
afterEach(() => {
  for (const k of KEYS) g[k] = saved[k];
});

describe("Coach's count in the menu: findings worth doing that this browser has not seen", () => {
  it("counts the unseen ones, and opening the Coach page clears them", async () => {
    g.fetch = async () => ({
      ok: true,
      json: async () => ({ ok: true, worth: ["a", "b", "c"] }),
    });
    const m = await import("../../../src/coach/ui/coach-count.js");
    const timers: (() => void)[] = [];
    const real = globalThis.setTimeout;
    (globalThis as unknown as G).setTimeout = (f: () => void) => {
      timers.push(f);
      return 0;
    };
    try {
      m.mountCoachCount();
      timers.shift()!();
      await new Promise((ok) => real(ok, 20));
    } finally {
      globalThis.setTimeout = real;
    }
    expect(counts.at(-1)).toBe(3);
    m.markCoachSeen(["a", "b"]);
    expect(counts.at(-1)).toBe(1);
    m.markCoachSeen(["c"]);
    expect(counts.at(-1)).toBe(0);
  });

  it("a finding seen before stays seen, and a new one counts", async () => {
    store["den-coach-seen"] = JSON.stringify(["a"]);
    g.fetch = async () => ({
      ok: true,
      json: async () => ({ ok: true, worth: ["a", "d"] }),
    });
    const m = await import("../../../src/coach/ui/coach-count.js");
    const timers: (() => void)[] = [];
    const real = globalThis.setTimeout;
    (globalThis as unknown as G).setTimeout = (f: () => void) => {
      timers.push(f);
      return 0;
    };
    try {
      m.mountCoachCount();
      timers.shift()!();
      await new Promise((ok) => real(ok, 20));
    } finally {
      globalThis.setTimeout = real;
    }
    expect(counts.at(-1)).toBe(1);
  });
});
