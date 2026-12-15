import { describe, expect, it } from "@jest/globals";
import type * as http from "http";
import {
  COACH_APPLY_ROUTES,
  handleCoachApplyRoute,
  type CoachApplyDeps,
} from "../../../src/coach/coach-apply-routes.js";
import type { CoachFinding } from "../../../src/coach/findings.js";
import { improvedOf } from "../../../src/coach/improved.js";

const W = {
  from: "2026-11-15T12:00:00.000Z",
  to: "2026-11-22T12:00:00.000Z",
  days: 7,
};
const DENIED: CoachFinding = {
  id: "denials:worker",
  kind: "denials",
  agent: "worker",
  workspace: "shop",
  title: "t",
  evidence: { denials_per_day: 30 },
  proposal: "p",
  window: W,
  persona: "worker",
  refused: [{ label: "gh pr", rule: "gh pr", n: 9 }],
  samples: [{ at: W.to, text: "SAMPLE-ONE", problems: [] }],
};

function harness(over: Partial<CoachApplyDeps> = {}) {
  const sent: { status: number; body: Record<string, unknown> }[] = [];
  const asked: { args: Record<string, unknown> }[] = [];
  const told: { agent: string; text: string }[] = [];
  const links: unknown[] = [];
  let body = "{}";
  const d: CoachApplyDeps = {
    sendJson: (_res, b, status = 200) =>
      void sent.push({ status, body: b as Record<string, unknown> }),
    approve: () => ({ ok: true, session: "s" }),
      decide: () => Promise.resolve({ ok: true }),
      undo: {
        start: (persona, workspace) => ({ persona, workspace, before: null }),
        finish: (start) => ({ ...start, after: null }),
        stands: () => true,
        run: () => true,
      },
      unlink: () => undefined,
      notAPerson: () => false,
    readBody: () => Promise.resolve(body),
    audit: () => undefined,
    openFindings: () => [DENIED],
    linkOf: () => null,
    stateOf: () => "waiting",
    ask: (_req, b) => {
      asked.push(b as never);
      return Promise.resolve({ status: 202, body: { ok: true, id: "a1" } });
    },
    link: (...a) => void links.push(a),
    personaOf: () => ({
      instructions: "Base.",
      allowedCommands: [],
      shipped: false,
    }),
    running: () => Promise.resolve(true),
    tell: (agent, text) => void told.push({ agent, text }),
    ...over,
  };
  const call = async (route: string, b: unknown) => {
    body = JSON.stringify(b);
    await handleCoachApplyRoute(
      { method: "POST" } as http.IncomingMessage,
      { setHeader: () => undefined } as unknown as http.ServerResponse,
      route,
      d,
    );
    return sent.at(-1)!;
  };
  return { call, asked, told, links };
}

describe("Improve and Tell", () => {
  it("adds the tell route beside apply", () => {
    expect(COACH_APPLY_ROUTES).toEqual([
      "/api/coach/apply",
      "/api/coach/tell",
      "/api/coach/unapply",
    ]);
  });

  it("asks for the chosen allow rules, and keeps the number it started from", async () => {
    const h = harness();
    const r = await h.call("/api/coach/apply", {
      id: "denials:worker",
      allow: ["gh pr"],
    });
    expect(r.status).toBe(200);
    expect(h.asked[0].args.allowedCommands).toEqual(["gh pr"]);
    expect(h.links[0]).toEqual([
      "denials:worker",
      "a1",
      expect.any(String),
      30,
      expect.objectContaining({ persona: "worker" }),
    ]);
  });

  it("refuses an allow list that isn't a list of strings", async () => {
    const h = harness();
    const r = await h.call("/api/coach/apply", {
      id: "denials:worker",
      allow: "gh pr",
    });
    expect(r.body.code).toBe("bad_body");
  });

  it("tells the finding's agent, with the samples", async () => {
    const h = harness();
    const r = await h.call("/api/coach/tell", { id: "denials:worker" });
    expect(r.status).toBe(202);
    expect(h.told[0].agent).toBe("worker");
    expect(h.told[0].text).toContain("SAMPLE-ONE");
  });

  it("says so when the agent isn't running", async () => {
    const h = harness({ running: () => Promise.resolve(false) });
    const r = await h.call("/api/coach/tell", { id: "denials:worker" });
    expect(r.body.code).toBe("not_running");
    expect(h.told).toEqual([]);
  });

  it("only a person tells", async () => {
    const h = harness({ notAPerson: () => true });
    const r = await h.call("/api/coach/tell", { id: "denials:worker" });
    expect(r.status).toBe(403);
    expect(h.told).toEqual([]);
  });
});

describe("whether the number moved after Improve", () => {
  const link = { approval: "a1", at: W.from, was: 30 };
  const after = "2026-11-23T00:00:00.000Z";
  const applied = () => ({ state: "applied" as const, decidedAt: W.to });
  const run = (ranAt: string, n?: number) =>
    improvedOf(
      { "denials:worker": link },
      applied,
      ranAt,
      n === undefined ? [] : [{ ...DENIED, evidence: { denials_per_day: n } }],
    )["denials:worker"];

  it("says nothing about the number before the next run", () => {
    expect(run("2026-11-22T00:00:00.000Z", 30)).toEqual({ at: W.to });
  });
  it.each([
    [12, "down"],
    [30, "same"],
    [44, "up"],
  ])("reads %s as %s", (n, moved) => {
    expect(run(after, n)).toEqual({ at: W.to, was: 30, now: n, moved });
  });
  it("reads a finding that is gone as cleared", () => {
    expect(run(after)).toEqual({ at: W.to, was: 30, moved: "cleared" });
  });
});
