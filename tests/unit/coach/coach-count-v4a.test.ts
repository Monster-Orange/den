import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

type G = Record<string, unknown>;
const g = globalThis as unknown as G;
const KEYS = ["window", "document", "localStorage", "fetch"];
let saved: G = {};
let counts: number[] = [];
let store: Record<string, string> = {};
let keys: unknown[][] = [];
let urls: string[] = [];
let rawFetches = 0;

function install(body: unknown) {
  g.window = {
    denShell: {
      setState: (s: { coachNew: number }) => void counts.push(s.coachNew),
      api: async (_m: string, url: string) => {
        urls.push(url);
        return body;
      },
    },
    denQuery: {
      get: (key: unknown[], fetcher: () => Promise<unknown>) => {
        keys.push(key);
        return fetcher();
      },
    },
  };
}

async function runPoll() {
  jest.resetModules();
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
  return m;
}

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, g[k]]));
  counts = [];
  store = {};
  keys = [];
  urls = [];
  rawFetches = 0;
  g.fetch = async () => {
    rawFetches += 1;
    throw new Error("raw fetch");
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

const WORTH = (worth: string[], extra: Record<string, unknown> = {}) => ({
  ok: true,
  on: true,
  ranAt: "2026-12-17T12:00:00.000Z",
  worth,
  ...extra,
});

describe("Coach's count in the menu: findings worth doing that this browser has not seen", () => {
  it("reads through the shared query client, never a raw fetch", async () => {
    install(WORTH(["a"]));
    await runPoll();
    expect(rawFetches).toBe(0);
    expect(keys).toEqual([["coach", "worth"]]);
    expect(urls).toEqual(["/api/coach/worth"]);
    expect(counts.at(-1)).toBe(1);
  });

  it("counts the unseen ones, and opening the Coach page clears them", async () => {
    install(WORTH(["a", "b", "c"]));
    const m = await runPoll();
    expect(counts.at(-1)).toBe(3);
    m.markCoachSeen(["a", "b"]);
    expect(counts.at(-1)).toBe(1);
    m.markCoachSeen(["c"]);
    expect(counts.at(-1)).toBe(0);
  });

  it("a finding seen before stays seen, and a new one counts", async () => {
    store["den-coach-seen"] = JSON.stringify(["a"]);
    install(WORTH(["a", "d"]));
    await runPoll();
    expect(counts.at(-1)).toBe(1);
  });

  it("shows no number at 0 findings worth doing", async () => {
    install(WORTH([]));
    await runPoll();
    expect(counts.at(-1)).toBe(0);
  });

  it("shows no number when the Coach is off", async () => {
    install(WORTH(["a", "b"], { on: false }));
    await runPoll();
    expect(counts.at(-1)).toBe(0);
  });

  it("shows no number before the first run", async () => {
    install(WORTH(["a", "b"], { ranAt: null }));
    await runPoll();
    expect(counts.at(-1)).toBe(0);
  });
});
