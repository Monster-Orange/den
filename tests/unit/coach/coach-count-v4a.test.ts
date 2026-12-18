import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";

type G = Record<string, unknown>;
const g = globalThis as unknown as G;
const KEYS = ["window", "document", "fetch"];
let saved: G = {};
let counts: number[] = [];
let keys: unknown[][] = [];
let calls: string[] = [];
let rawFetches = 0;
let body: Record<string, unknown> = {};

function install() {
  g.window = {
    denShell: {
      setState: (s: { coachNew: number }) => void counts.push(s.coachNew),
      api: async (m: string, url: string) => {
        calls.push(`${m} ${url}`);
        if (m === "POST") {
          body = { ...body, unseen: [] };
          return { ok: true };
        }
        return body;
      },
    },
    denQuery: {
      get: (key: unknown[], fetcher: () => Promise<unknown>) => {
        keys.push(key);
        return fetcher();
      },
      save:
        (key: unknown[], run: () => Promise<unknown>) => async () => {
          keys.push(key);
          return run();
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
  keys = [];
  calls = [];
  rawFetches = 0;
  g.fetch = async () => {
    rawFetches += 1;
    throw new Error("raw fetch");
  };
  g.document = { hidden: false };
});
afterEach(() => {
  for (const k of KEYS) g[k] = saved[k];
});

const WORTH = (unseen: string[], extra: Record<string, unknown> = {}) => {
  body = {
    ok: true,
    on: true,
    ranAt: "2026-12-17T12:00:00.000Z",
    worth: ["a", "b", "c"],
    unseen,
    ...extra,
  };
  install();
};

describe("Coach's count in the menu: findings worth doing that the person has not seen", () => {
  it("reads through the shared query client, never a raw fetch", async () => {
    WORTH(["a"]);
    await runPoll();
    expect(rawFetches).toBe(0);
    expect(keys).toEqual([["coach", "worth"]]);
    expect(calls).toEqual(["GET /api/coach/worth"]);
    expect(counts.at(-1)).toBe(1);
  });

  it("counts the unseen ones the server reports", async () => {
    WORTH(["a", "b", "c"]);
    await runPoll();
    expect(counts.at(-1)).toBe(3);
  });

  it("opening the Coach page marks them seen through the client and clears the number", async () => {
    WORTH(["a", "b", "c"]);
    const m = await runPoll();
    await m.markCoachSeen();
    expect(calls).toContain("POST /api/coach/seen");
    expect(keys).toContainEqual(["coach", "seen"]);
    expect(rawFetches).toBe(0);
    expect(counts.at(-1)).toBe(0);
  });

  it("shows no number at 0 findings worth doing", async () => {
    WORTH([], { worth: [] });
    await runPoll();
    expect(counts.at(-1)).toBe(0);
  });

  it("shows no number when the Coach is off", async () => {
    WORTH(["a", "b"], { on: false });
    await runPoll();
    expect(counts.at(-1)).toBe(0);
  });

  it("shows no number before the first run", async () => {
    WORTH(["a", "b"], { ranAt: null });
    await runPoll();
    expect(counts.at(-1)).toBe(0);
  });
});
