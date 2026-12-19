import { describe, expect, it } from "@jest/globals";
import type { CoachReport } from "../../../src/coach/breakdown.js";
import {
  COACH_ROUTES,
  handleCoachRoute,
  type CoachRouteDeps,
} from "../../../src/coach/coach-routes.js";
import { createRunTracker } from "../../../src/coach/run-state.js";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";
import type { CoachPage } from "../../../src/coach/page-shape.js";

const REPORT = {
  version: 1,
  ranAt: "2026-12-18T06:00:00.000Z",
  window: { from: "", to: "", days: 7 },
  agents: [
    {
      agent: "gone",
      workspace: "shop",
      perDay: { polls_per_day: 6 },
    },
  ],
} as unknown as CoachReport;

const F = (
  id: string,
  kind: string,
  evidence: Record<string, number>,
  apply = true,
) =>
  ({
    id,
    kind,
    agent: id.split(":")[1],
    workspace: "shop",
    title: "t",
    evidence,
    proposal: "p",
    window: REPORT.window,
    ...(apply ? { apply: { action: "persona_update" } } : {}),
  }) as never;

interface Over {
  enabled?: boolean;
  report?: CoachReport | null;
  open?: unknown[];
  improved?: Record<string, unknown>;
  seen?: string[];
  tracker?: ReturnType<typeof createRunTracker>;
  nextAt?: number | null;
  person?: boolean;
}

function harness(o: Over = {}) {
  const sent: { body: Record<string, unknown>; status: number }[] = [];
  const turned: boolean[] = [];
  const marked: string[][] = [];
  const deps: CoachRouteDeps = {
    sendJson: (_res, body, status = 200) =>
      void sent.push({ body: body as Record<string, unknown>, status }),
    notAPerson: () => o.person === false,
    settings: () => ({ ...COACH_DEFAULTS, enabled: o.enabled ?? true }),
    latest: () => (o.report === undefined ? REPORT : o.report),
    run: async () => REPORT,
    audit: () => {},
    findings: () => ({
      open: (o.open ?? []) as never,
      dismissed: [],
      improved: (o.improved ?? {}) as never,
    }),
    dismiss: () => ({ ok: true }),
    undismiss: () => ({ ok: true }),
    readBody: async () => "{}",
    tracker: o.tracker ?? createRunTracker(),
    seen: { read: () => o.seen ?? [], mark: (ids) => void marked.push([...ids]) },
    nextAt: () => (o.nextAt === undefined ? Date.parse("2026-12-19T06:00:00Z") : o.nextAt),
    turnOn: () => void turned.push(true),
  };
  const call = (method: string, p: string) =>
    handleCoachRoute({ method } as never, {} as never, p, deps);
  const page = async () => {
    expect(await call("GET", "/api/coach/page")).toBe(true);
    return sent[sent.length - 1]!.body as unknown as CoachPage;
  };
  return { sent, call, page, turned, marked };
}

describe("issue 3137: GET /api/coach/page, the Coach page's one model", () => {
  it("is a Coach route and answers GET only", async () => {
    expect(COACH_ROUTES).toContain("/api/coach/page");
    const h = harness();
    expect(await h.call("POST", "/api/coach/page")).toBe(true);
    expect(h.sent[0]!.status).toBe(405);
  });

  it("off: state off and no lists", async () => {
    const p = await harness({ enabled: false, open: [F("polling:a", "polling", { polls_per_day: 30 })] }).page();
    expect([p.state, p.worth, p.also, p.earlier]).toEqual(["off", [], [], []]);
  });

  it("before the first report: state first", async () => {
    expect((await harness({ report: null }).page()).state).toBe("first");
  });

  it("a report and no run in flight: state idle, with last and next run", async () => {
    const p = await harness({ nextAt: Date.parse("2026-12-19T06:00:00Z") }).page();
    expect(p.state).toBe("idle");
    expect(p.run.lastAt).toBe(REPORT.ranAt);
    expect(p.run.nextAt).toBe("2026-12-19T06:00:00.000Z");
  });

  it("worth holds findings with an Improve, largest cost per week first; also holds the rest", async () => {
    const p = await harness({
      open: [
        F("denials:b", "denials", { denials_per_day: 5 }),
        F("polling:a", "polling", { polls_per_day: 41 }),
        F("msg_repeat:c", "msg_repeat", { sends: 9, sends_repeated: 4 }, false),
      ],
    }).page();
    expect(p.worth.map((f) => f.id)).toEqual(["polling:a", "denials:b"]);
    expect(p.also.map((f) => f.id)).toEqual(["msg_repeat:c"]);
    expect(p.worth.map((f) => f.canImprove)).toEqual([true, true]);
    expect(p.also[0]!.canImprove).toBe(false);
  });

  it("a finding names its kind, agent, project and cost per week as a count and a unit code", async () => {
    const p = await harness({
      open: [
        F("polling:a", "polling", { polls_per_day: 41 }),
        F("denials:b", "denials", { denials_per_day: 5 }),
        F("ask_r12:c", "ask_r12", { asks: 10, ask_r12_pass_pct: 40 }),
      ],
    }).page();
    const by = Object.fromEntries(p.worth.map((f) => [f.id, f]));
    expect(by["polling:a"]).toMatchObject({
      kind: "polling",
      agent: "a",
      project: "shop",
      cost: { count: 287, unit: "extra_calls" },
      improved: null,
    });
    expect(by["denials:b"]!.cost).toEqual({ count: 35, unit: "stops" });
    expect(by["ask_r12:c"]!.cost).toEqual({ count: 6, unit: "unclear_asks" });
  });

  it("a finding carries the numbers its title and sentence name", async () => {
    const p = await harness({
      open: [
        F("denials:b", "denials", { denials_per_day: 12 }),
        F("ask_r12:c", "ask_r12", { asks: 14, ask_r12_pass_pct: 36 }),
        F("no_rotation:d", "no_rotation", { compactions: 7, after: 3 }),
      ],
    }).page();
    const by = Object.fromEntries(p.worth.map((f) => [f.id, f]));
    expect(by["denials:b"]!.detail).toEqual({ perDay: 12 });
    expect(by["ask_r12:c"]!.detail).toEqual({ of: 14 });
    expect(by["no_rotation:d"]!.detail).toEqual({ limit: 3 });
  });

  it("an improved finding that is still open carries before and after", async () => {
    const p = await harness({
      open: [F("polling:a", "polling", { polls_per_day: 12 })],
      improved: { "polling:a": { at: "2026-12-10T09:00:00.000Z", was: 41, now: 12, moved: "down" } },
    }).page();
    expect(p.worth[0]!.improved).toEqual({ at: "2026-12-10T09:00:00.000Z", before: 41, after: 12 });
  });

  it("an improved finding gone from the report moves to earlier, with its before and today's after", async () => {
    const p = await harness({
      open: [],
      improved: { "polling:gone": { at: "2026-12-10T09:00:00.000Z", was: 38, moved: "cleared" } },
    }).page();
    expect(p.worth).toEqual([]);
    expect(p.earlier).toHaveLength(1);
    expect(p.earlier[0]).toMatchObject({
      id: "polling:gone",
      kind: "polling",
      agent: "gone",
      project: "shop",
      improved: { at: "2026-12-10T09:00:00.000Z", before: 38, after: 6 },
    });
  });

  it("unseenWorth lists the worth ids the Coach page has not marked seen", async () => {
    const p = await harness({
      open: [
        F("polling:a", "polling", { polls_per_day: 41 }),
        F("denials:b", "denials", { denials_per_day: 5 }),
        F("msg_repeat:c", "msg_repeat", { sends: 9, sends_repeated: 4 }, false),
      ],
      seen: ["polling:a"],
    }).page();
    expect(p.unseenWorth).toEqual(["denials:b"]);
  });

  it("running: state running with progress, and the last list stays", async () => {
    const tracker = createRunTracker();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const run = tracker.start(async (progress) => {
      progress(3, 5);
      await gate;
      return REPORT;
    }, () => 0);
    const p = await harness({ tracker, open: [F("polling:a", "polling", { polls_per_day: 41 })] }).page();
    expect(p.state).toBe("running");
    expect(p.run.progress).toEqual({ done: 3, total: 5 });
    expect(p.worth.map((f) => f.id)).toEqual(["polling:a"]);
    release();
    await run;
  });

  it("failed: names the agent and a reason code, and whether Run again helps; the last list stays", async () => {
    const tracker = createRunTracker();
    const { CoachRunError } = await import("../../../src/coach/run-state.js");
    const err = new CoachRunError("x");
    err.agentId = "writer";
    err.reasonCode = "file_being_written";
    await tracker.start(async () => {
      throw err;
    }, () => 0);
    const p = await harness({ tracker, open: [F("polling:a", "polling", { polls_per_day: 41 })] }).page();
    expect(p.state).toBe("failed");
    expect(p.run.failed).toEqual({ at: "1970-01-01T00:00:00.000Z", agentId: "writer", reasonCode: "file_being_written", retryHelps: true });
    expect(p.worth.map((f) => f.id)).toEqual(["polling:a"]);
  });

  it("a missing record fails with record_missing and Run again does not help", async () => {
    const tracker = createRunTracker();
    const { CoachRunError } = await import("../../../src/coach/run-state.js");
    const err = new CoachRunError("x");
    err.agentId = "ghost";
    err.reasonCode = "record_missing";
    await tracker.start(async () => {
      throw err;
    }, () => 0);
    const p = await harness({ tracker }).page();
    expect(p.run.failed).toEqual({ at: "1970-01-01T00:00:00.000Z", agentId: "ghost", reasonCode: "record_missing", retryHelps: false });
  });
});

describe("issue 3137: POST /api/coach/seen and /api/coach/turn-on", () => {
  it("seen marks the current worth ids as seen, for a person", async () => {
    const h = harness({
      open: [
        F("polling:a", "polling", { polls_per_day: 41 }),
        F("msg_repeat:c", "msg_repeat", { sends: 9, sends_repeated: 4 }, false),
      ],
    });
    expect(await h.call("POST", "/api/coach/seen")).toBe(true);
    expect(h.sent[0]!.status).toBe(200);
    expect(h.marked).toEqual([["polling:a"]]);
  });

  it("seen is refused to an agent", async () => {
    const h = harness({ person: false, open: [F("polling:a", "polling", { polls_per_day: 41 })] });
    await h.call("POST", "/api/coach/seen");
    expect([h.sent[0]!.status, h.sent[0]!.body.code, h.marked]).toEqual([403, "person_only", []]);
  });

  it("turn-on turns the Coach on at once, for a person", async () => {
    const h = harness({ enabled: false });
    expect(await h.call("POST", "/api/coach/turn-on")).toBe(true);
    expect([h.sent[0]!.status, h.turned]).toEqual([200, [true]]);
  });

  it("turn-on is refused to an agent, and turns nothing on", async () => {
    const h = harness({ enabled: false, person: false });
    await h.call("POST", "/api/coach/turn-on");
    expect([h.sent[0]!.status, h.sent[0]!.body.code, h.turned]).toEqual([403, "person_only", []]);
  });

  it("turn-on answers POST only", async () => {
    const h = harness({ enabled: false });
    await h.call("GET", "/api/coach/turn-on");
    expect([h.sent[0]!.status, h.turned]).toEqual([405, []]);
  });
});
