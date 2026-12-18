import { describe, expect, it } from "@jest/globals";
import type { CoachReport } from "../../../src/coach/breakdown.js";
import {
  COACH_ROUTES,
  handleCoachRoute,
  type CoachRouteDeps,
} from "../../../src/coach/coach-routes.js";
import { COACH_DEFAULTS } from "../../../src/coach/settings.js";

const REPORT = {
  version: 1,
  ranAt: "2026-11-22T12:00:00.000Z",
} as CoachReport;

function harness(enabled: boolean, report: CoachReport | null) {
  const sent: { body: Record<string, unknown>; status: number }[] = [];
  const deps: CoachRouteDeps = {
    sendJson: (_res, body, status = 200) =>
      void sent.push({ body: body as Record<string, unknown>, status }),
    notAPerson: () => false,
    settings: () => ({ ...COACH_DEFAULTS, enabled }),
    latest: () => report,
    run: async () => REPORT,
    audit: () => {},
    findings: () => ({
      open: [
        { id: "f1", kind: "polling", apply: { persona: "p" } },
        { id: "f2", kind: "no_rotation" },
        { id: "f3", kind: "refusals", apply: { persona: "q" } },
      ] as never,
      dismissed: [],
    }),
    dismiss: () => ({ ok: true }),
    undismiss: () => ({ ok: true }),
    readBody: async () => "{}",
  };
  const call = (method: string, p: string) =>
    handleCoachRoute({ method } as never, {} as never, p, deps);
  return { sent, call };
}

describe("GET /api/coach/worth: the findings worth doing, for the menu's count", () => {
  it("is a Coach route", () => {
    expect(COACH_ROUTES).toContain("/api/coach/worth");
  });

  it("lists the ids of open findings that have an Improve, and when the report ran", async () => {
    const h = harness(true, REPORT);
    expect(await h.call("GET", "/api/coach/worth")).toBe(true);
    expect(h.sent[0]!.status).toBe(200);
    expect(h.sent[0]!.body).toEqual({
      ok: true,
      on: true,
      ranAt: REPORT.ranAt,
      worth: ["f1", "f3"],
      unseen: ["f1", "f3"],
    });
  });

  it("off, or before the first report: no ids", async () => {
    const off = harness(false, REPORT);
    await off.call("GET", "/api/coach/worth");
    expect(off.sent[0]!.body).toMatchObject({ on: false, worth: [] });
    const first = harness(true, null);
    await first.call("GET", "/api/coach/worth");
    expect(first.sent[0]!.body).toMatchObject({
      on: true,
      ranAt: null,
      worth: [],
    });
  });

  it("anything but GET is refused", async () => {
    const h = harness(true, REPORT);
    await h.call("POST", "/api/coach/worth");
    expect(h.sent[0]!.status).toBe(405);
  });
});
