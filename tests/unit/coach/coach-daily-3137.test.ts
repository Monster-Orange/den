import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it } from "@jest/globals";
import type { CoachReport } from "../../../src/coach/breakdown.js";
import {
  dailyTick,
  nextRunAt,
  startDailyCoach,
  type DailyDeps,
} from "../../../src/coach/daily.js";
import type { CoachPage } from "../../../src/coach/page-shape.js";
import { createRunTracker } from "../../../src/coach/run-state.js";
import {
  bellPrefs,
  bellView,
  NotificationStore,
} from "../../../src/notifications/notifications.js";
import { markSeen, readSeen, runThenForget } from "../../../src/coach/seen.js";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";

const at = (d: number, h: number, m = 0) =>
  new Date(2026, 11, d, h, m, 0, 0).getTime();

const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const finding = (id: string, count: number) => ({
  id,
  kind: "polling",
  agent: id.split(":")[1]!,
  project: "shop",
  cost: { count, unit: "extra_calls" as const },
  improved: null,
  canImprove: true,
});

function rig(
  o: {
    run_at?: string;
    enabled?: boolean;
    lastAt?: string;
    unseen?: string[];
    worth?: ReturnType<typeof finding>[];
  } = {},
) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3137-"));
  tmp.push(stateDir);
  let clock = at(18, 5, 0);
  const runs: number[] = [];
  const notes: Record<string, unknown>[] = [];
  const worth = o.worth ?? [
    finding("polling:a", 287),
    finding("denials:b", 35),
  ];
  const deps: DailyDeps = {
    stateDir,
    settings: () => ({
      ...COACH_DEFAULTS,
      enabled: o.enabled ?? true,
      run_at: o.run_at ?? "06:00",
    }),
    now: () => clock,
    tracker: createRunTracker(),
    run: async () => {
      runs.push(clock);
      return { version: 1 } as CoachReport;
    },
    page: () =>
      ({
        ok: true,
        state: "idle",
        run: {
          lastAt: o.lastAt ?? null,
          nextAt: null,
          progress: null,
          failed: null,
        },
        worth,
        also: [],
        earlier: [],
        unseenWorth: o.unseen ?? worth.map((f) => f.id),
      }) as CoachPage,
    bell: () =>
      ({
        add: (n: Record<string, unknown>) => {
          notes.push(n);
          return null;
        },
      }) as never,
  };
  return {
    deps,
    runs,
    notes,
    set: (t: number) => void (clock = t),
    tick: () => dailyTick(deps),
  };
}

describe("issue 3137: nextRunAt is the next local run_at after now", () => {
  it("before the time: today; after it: tomorrow", () => {
    expect(nextRunAt(at(18, 5), "06:00")).toBe(at(18, 6));
    expect(nextRunAt(at(18, 6), "06:00")).toBe(at(19, 6));
    expect(nextRunAt(at(18, 9, 10), "07:30")).toBe(at(19, 7, 30));
  });
});

describe("issue 3137: the daily Coach run, with no one on the page", () => {
  it("does not run before run_at", async () => {
    const r = rig();
    r.set(at(18, 5, 59));
    expect((await r.tick()).ran).toBe(false);
    expect(r.runs).toEqual([]);
  });

  it("runs at run_at, and only once that day however often it ticks", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    expect((await r.tick()).ran).toBe(true);
    r.set(at(18, 6, 1));
    expect((await r.tick()).ran).toBe(false);
    r.set(at(18, 23, 59));
    expect((await r.tick()).ran).toBe(false);
    expect(r.runs).toHaveLength(1);
  });

  it("runs again the next day", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    await r.tick();
    r.set(at(19, 6, 0));
    expect((await r.tick()).ran).toBe(true);
    expect(r.runs).toHaveLength(2);
  });

  it("a run missed while Den was off runs at the next start, even before the next run_at", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    await r.tick();
    r.set(at(20, 3, 0));
    expect((await r.tick()).ran).toBe(true);
    expect(r.runs).toHaveLength(2);
  });

  it("a Den that never ran has missed nothing: a start after run_at waits for the next one", async () => {
    const r = rig();
    r.set(at(18, 15, 0));
    expect((await r.tick()).ran).toBe(false);
    r.set(at(19, 5, 59));
    expect((await r.tick()).ran).toBe(false);
    r.set(at(19, 9, 0));
    expect((await r.tick()).ran).toBe(true);
    expect(r.runs).toHaveLength(1);
  });

  it("a run that is not yet due is not a missed one", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    await r.tick();
    r.set(at(19, 3, 0));
    expect((await r.tick()).ran).toBe(false);
  });

  it("run_at is honoured", async () => {
    const r = rig({ run_at: "07:30" });
    r.set(at(18, 7, 29));
    expect((await r.tick()).ran).toBe(false);
    r.set(at(18, 7, 30));
    expect((await r.tick()).ran).toBe(true);
  });

  it("does nothing while the Coach is off", async () => {
    const r = rig({ enabled: false });
    r.set(at(18, 9, 0));
    expect((await r.tick()).ran).toBe(false);
    expect(r.runs).toEqual([]);
  });

  it("does not start a second run while one is going", async () => {
    const r = rig();
    let release!: () => void;
    const gate = new Promise<void>((x) => (release = x));
    const going = r.deps.tracker.start(
      async () => {
        await gate;
        return { version: 1 } as CoachReport;
      },
      () => 0,
    );
    r.set(at(18, 6, 0));
    expect((await r.tick()).ran).toBe(false);
    release();
    await going;
  });

  it("a failed run is not retried the same day", async () => {
    const r = rig();
    r.deps.run = async () => {
      throw new Error("x");
    };
    r.set(at(18, 6, 0));
    expect((await r.tick()).ran).toBe(true);
    r.set(at(18, 6, 5));
    expect((await r.tick()).ran).toBe(false);
  });

  it("startDailyCoach ticks once at start and then on the injected timer, and stops", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    const fns: (() => void)[] = [];
    let stopped = false;
    const stop = startDailyCoach(r.deps, (fn) => {
      fns.push(fn);
      return () => void (stopped = true);
    });
    await new Promise((x) => setImmediate(x));
    expect(r.runs).toHaveLength(1);
    expect(fns).toHaveLength(1);
    stop();
    expect(stopped).toBe(true);
  });
});

describe("issue 3137: a restart during the daily run", () => {
  const stopped = () => {
    const r = rig();
    r.deps.run = () => {
      r.runs.push(r.deps.now());
      return new Promise<CoachReport>(() => undefined);
    };
    const restart = () => {
      r.deps.tracker = createRunTracker();
      void r.tick();
    };
    return { r, restart };
  };

  it("runs that day again at the next start, once", () => {
    const { r, restart } = stopped();
    r.set(at(18, 6, 0));
    restart();
    r.set(at(18, 6, 5));
    restart();
    r.set(at(18, 6, 10));
    restart();
    expect(r.runs).toEqual([at(18, 6, 0), at(18, 6, 5)]);
  });

  it("the next day runs as usual", () => {
    const { r, restart } = stopped();
    r.set(at(18, 6, 0));
    restart();
    restart();
    r.set(at(19, 6, 0));
    restart();
    expect(r.runs).toHaveLength(3);
  });
});

describe("issue 3137: a finding that cleared is new when it comes back", () => {
  it("a good run forgets seen ids that are no longer open; a failed run forgets nothing", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3137-seen-"));
    tmp.push(dir);
    markSeen(dir, ["polling:a", "denials:b"]);
    await expect(
      runThenForget(
        dir,
        () => Promise.reject(new Error("x")),
        () => [],
      ),
    ).rejects.toThrow();
    expect(readSeen(dir)).toEqual(["polling:a", "denials:b"]);
    await runThenForget(
      dir,
      () => Promise.resolve(1),
      () => ["polling:a"],
    );
    expect(readSeen(dir)).toEqual(["polling:a"]);
  });
});

describe("issue 3137: one Coach note in the bell, never a pile", () => {
  it("a new note replaces the ones already read", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3137-pile-"));
    tmp.push(dir);
    const store = new NotificationStore(dir);
    const add = () =>
      store.add({
        kind: "finished",
        subject: "record:coach:worth",
        scope: "den/coach",
        text: "x",
      })!;
    add();
    store.markRead({ all: true });
    add();
    store.markRead({ all: true });
    const last = add();
    expect(store.list().map((n) => n.id)).toEqual([last.id]);
  });
});

describe("issue 3137: the Coach's bell note", () => {
  it("one note after a run that finds something unseen, naming the count and the biggest, linking the Coach page", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    const out = await r.tick();
    expect(out.noted).toBe(true);
    expect(r.notes).toHaveLength(1);
    const n = r.notes[0] as {
      msg: { key: string; vars: Record<string, unknown> };
      link: string;
      text: string;
      subject: string;
    };
    expect(n.msg.vars).toMatchObject({ count: 2, id: "polling:a", agent: "a" });
    expect(n.link).toBe("/server-agent?tab=coach");
    expect(n.msg.key).toBe("bell.m.coachWorth");
  });

  it("the note carries the time the Coach ran, for the bell to show", async () => {
    const lastAt = "2026-12-18T06:10:00.000Z";
    const r = rig({ lastAt });
    r.set(at(18, 6, 0));
    await r.tick();
    const n = r.notes[0] as { msg: { vars: Record<string, unknown> } };
    expect(n.msg.vars.ranAt).toBe(lastAt);
  });

  it("the note is in the bell of a person who never touched the bell settings, without agents' finished turns", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    await r.tick();
    const note = {
      ...(r.notes[0] as object),
      id: "n1",
      at: new Date().toISOString(),
      readBy: [],
    } as never;
    const turn = {
      id: "n2",
      kind: "finished",
      subject: "agent:planner",
      scope: "north",
      text: "planner finished",
      at: new Date().toISOString(),
      readBy: [],
    } as never;
    const view = bellView([note, turn], bellPrefs({}));
    expect(view.coach.map((n) => n.id)).toEqual(["n1"]);
    expect(view.recent).toEqual([]);
    expect(view.unread).toBe(0);
    const chosen = bellView(
      [note],
      bellPrefs({ notifications: { kinds: { finished: false } } }),
    );
    expect(chosen.coach).toEqual([]);
    expect(chosen.unread).toBe(0);
  });

  it("the note carries what its second line needs", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    await r.tick();
    expect(
      (r.notes[0] as { msg: { vars: Record<string, unknown> } }).msg.vars,
    ).toMatchObject({ kind: "polling" });
  });

  it("at most one note a day, even after Run now", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    await r.tick();
    r.set(at(18, 15, 0));
    r.deps.settings = () => ({ ...COACH_DEFAULTS, run_at: "06:00" });
    const { noteAfterRun } = await import("../../../src/coach/daily.js");
    expect(noteAfterRun(r.deps)).toBe(false);
    expect(r.notes).toHaveLength(1);
  });

  it("a note again the next day", async () => {
    const r = rig();
    r.set(at(18, 6, 0));
    await r.tick();
    r.set(at(19, 6, 0));
    await r.tick();
    expect(r.notes).toHaveLength(2);
  });

  it("no note when nothing worth doing was found", async () => {
    const r = rig({ worth: [], unseen: [] });
    r.set(at(18, 6, 0));
    expect((await r.tick()).noted).toBe(false);
    expect(r.notes).toEqual([]);
  });

  it("no note when everything worth doing was already seen", async () => {
    const r = rig({ unseen: [] });
    r.set(at(18, 6, 0));
    expect((await r.tick()).noted).toBe(false);
    expect(r.notes).toEqual([]);
  });

  it("no note after a failed run", async () => {
    const r = rig();
    r.deps.run = async () => {
      throw new Error("x");
    };
    r.set(at(18, 6, 0));
    await r.tick();
    expect(r.notes).toEqual([]);
  });
});
