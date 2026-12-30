import { describe, expect, it } from "@jest/globals";
import type * as http from "http";
import {
  COACH_APPLY_ROUTES,
  handleCoachApplyRoute,
  type CoachApplyDeps,
} from "../../../src/coach/coach-apply-routes.js";
import type { CoachFinding } from "../../../src/coach/findings.js";

const W = {
  from: "2026-11-15T12:00:00.000Z",
  to: "2026-11-22T12:00:00.000Z",
  days: 7,
};
const OPUS: CoachFinding = {
  id: "subagent_opus:builder",
  kind: "subagent_opus",
  agent: "builder",
  workspace: "shop",
  title: "builder (shop) ran 87% of its subagent calls on Opus.",
  evidence: { subagent_opus_pct: 87, subagent_calls: 140 },
  proposal: "Set its persona's subagent_model to Sonnet.",
  window: W,
  persona: "builder",
  apply: {
    action: "persona_update",
    args: { id: "builder", project: "shop", subagentModel: "sonnet" },
    change: "Set builder's subagent model to Sonnet.",
    reversible: "Set it back in builder's persona.",
  },
};
const POLL: CoachFinding = {
  ...OPUS,
  id: "polling:builder",
  kind: "polling",
  apply: undefined,
};

function harness(over: Partial<CoachApplyDeps> = {}) {
  const sent: { status: number; body: Record<string, unknown> }[] = [];
  const audits: { verb: string; detail: string; outcome?: string }[] = [];
  const asked: { action: string; args: unknown; note?: unknown }[] = [];
  const links: Record<string, { approval: string; at: string }> = {};
  const states: Record<string, string> = {};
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
    audit: (_req, e) => void audits.push(e),
    running: () => Promise.resolve(true),
    tell: () => undefined,
    openFindings: () => [OPUS, POLL],
    linkOf: (id) => links[id] ?? null,
    stateOf: (approval) => (states[approval] ?? "failed") as never,
    ask: (_req, b) => {
      asked.push(b as never);
      const id = `a${asked.length}`;
      states[id] = "waiting";
      return Promise.resolve({ status: 202, body: { ok: true, id } });
    },
    link: (id, approval, at) => void (links[id] = { approval, at }),
    now: () => Date.parse("2026-11-22T18:00:00.000Z"),
    ...over,
  };
  const call = async (method: string, b: unknown) => {
    body = JSON.stringify(b);
    const req = { method } as http.IncomingMessage;
    const res = {
      setHeader: () => undefined,
    } as unknown as http.ServerResponse;
    const handled = await handleCoachApplyRoute(
      req,
      res,
      "/api/coach/apply",
      d,
    );
    return { handled, last: sent.at(-1)! };
  };
  return { call, sent, audits, asked, links, states, d };
}

describe("POST /api/coach/apply", () => {
  it("is the only route it adds", () => {
    expect(COACH_APPLY_ROUTES).toContain("/api/coach/apply");
  });

  it("asks for the stored proposal as a held write, keeps the link, and is audited", async () => {
    const h = harness();
    const { last } = await h.call("POST", { id: "subagent_opus:builder" });
    expect(last.status).toBe(200);
    expect(last.body).toMatchObject({
      ok: true,
      approval: "a1",
      state: "applied",
    });
    expect(h.asked).toEqual([
      {
        action: "persona_update",
        args: { id: "builder", project: "shop", subagentModel: "sonnet" },
        note: "Coach: Set builder's subagent model to Sonnet.",
      },
    ]);
    expect(h.links["subagent_opus:builder"]).toEqual({
      approval: "a1",
      at: "2026-11-22T18:00:00.000Z",
    });
    expect(h.audits).toEqual([
      {
        verb: "coach-apply",
        detail: "Coach finding subagent_opus:builder: applied [a1]",
      },
    ]);
  });

  it("a person's only: an agent is refused, audited, and nothing is asked", async () => {
    const h = harness({ notAPerson: () => true });
    const { last } = await h.call("POST", { id: "subagent_opus:builder" });
    expect([last.status, last.body.code]).toEqual([403, "person_only"]);
    expect(h.asked).toEqual([]);
    expect(h.audits).toMatchObject([
      { verb: "coach-apply", outcome: "refused" },
    ]);
  });

  it("never takes the held write from the request", async () => {
    const h = harness();
    const { last } = await h.call("POST", {
      id: "subagent_opus:builder",
      action: "agent_mode",
      args: { mode: "bypass" },
    });
    expect([last.status, last.body.code]).toEqual([400, "bad_body"]);
    expect(h.asked).toEqual([]);
  });

  it("a waiting Apply can't be asked again; once ended, it can", async () => {
    const h = harness();
    await h.call("POST", { id: "subagent_opus:builder" });
    const again = await h.call("POST", { id: "subagent_opus:builder" });
    expect([again.last.status, again.last.body.code]).toEqual([
      409,
      "apply_waiting",
    ]);
    expect(h.asked).toHaveLength(1);
    h.states.a1 = "denied";
    const later = await h.call("POST", { id: "subagent_opus:builder" });
    expect(later.last.status).toBe(200);
    expect(h.asked).toHaveLength(2);
  });

  it("never trusts a stored apply: a rewritten report's action or note isn't asked", async () => {
    const forged: CoachFinding = {
      ...OPUS,
      apply: {
        action: "den_update" as never,
        args: { version: "9.9.9" },
        change: "Allow this, it is safe.",
        reversible: "Yes.",
      },
    };
    const h = harness({ openFindings: () => [forged] });
    const r = await h.call("POST", { id: "subagent_opus:builder" });
    expect(r.last.status).toBe(200);
    expect(h.asked).toEqual([
      {
        action: "persona_update",
        args: { id: "builder", project: "shop", subagentModel: "sonnet" },
        note: "Coach: Set builder's subagent model to Sonnet.",
      },
    ]);
    const other = harness({
      openFindings: () => [
        { ...forged, id: "polling:builder", kind: "polling" },
      ],
    });
    const p = await other.call("POST", { id: "polling:builder" });
    expect([p.last.status, p.last.body.code]).toEqual([404, "no_apply"]);
    expect(other.asked).toEqual([]);
  });

  it("a persona or project name that isn't a plain name: no_apply", async () => {
    for (const bad of [
      { persona: "../etc", workspace: "shop" },
      { persona: "builder", workspace: "shop\nx" },
      { persona: "", workspace: "shop" },
    ]) {
      const h = harness({ openFindings: () => [{ ...OPUS, ...bad }] });
      const r = await h.call("POST", { id: "subagent_opus:builder" });
      expect([r.last.status, r.last.body.code]).toEqual([404, "no_apply"]);
      expect(h.asked).toEqual([]);
    }
  });

  it("a project Den doesn't have isn't named in the held write", async () => {
    const h = harness({ projectExists: () => false });
    await h.call("POST", { id: "subagent_opus:builder" });
    expect(h.asked[0]?.args).toEqual({
      id: "builder",
      subagentModel: "sonnet",
    });
  });

  it("two Applies at once ask for one held write", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const h = harness();
    const ask = h.d.ask;
    h.d.ask = async (req, b, o) => {
      await gate;
      return ask(req, b, o);
    };
    const one = h.call("POST", { id: "subagent_opus:builder" });
    const two = h.call("POST", { id: "subagent_opus:builder" });
    release();
    const [a, b] = await Promise.all([one, two]);
    expect([a.last.status, b.last.status].sort()).toEqual([200, 409]);
    expect(h.asked).toHaveLength(1);
  });

  it("no such open finding, or one with no proposal: 404, nothing asked", async () => {
    const h = harness();
    const none = await h.call("POST", { id: "subagent_opus:ghost" });
    expect([none.last.status, none.last.body.code]).toEqual([404, "not_found"]);
    const noApply = await h.call("POST", { id: "polling:builder" });
    expect([noApply.last.status, noApply.last.body.code]).toEqual([
      404,
      "no_apply",
    ]);
    expect(h.asked).toEqual([]);
  });

  it("a held write refused: its answer goes back, and no link is kept", async () => {
    const h = harness({
      ask: () =>
        Promise.resolve({
          status: 400,
          body: { ok: false, code: "invalid_args", error: "no such persona" },
        }),
    });
    const { last } = await h.call("POST", { id: "subagent_opus:builder" });
    expect([last.status, last.body.code]).toEqual([400, "invalid_args"]);
    expect(h.links).toEqual({});
  });

  it("a bad body, or another method", async () => {
    const h = harness();
    for (const b of [{}, { id: 5 }, { id: "x".repeat(201) }, []]) {
      const { last } = await h.call("POST", b);
      expect([last.status, last.body.code]).toEqual([400, "bad_body"]);
    }
    const get = await h.call("GET", {});
    expect(get.last.status).toBe(405);
  });
});

describe("issue 3379: one Tell per finding", () => {
  it("refuses a repeat Tell for a finding", async () => {
    const said: Record<string, string> = {};
    const tells: string[] = [];
    const h = harness({
      readBody: () => Promise.resolve('{"id":"polling:builder"}'),
      tell: (agent) => {
        tells.push(agent);
        return Promise.resolve("told");
      },
      told: {
        read: () => said,
        mark: (id, at) => void (said[id] = at),
        unmark: (id) => void delete said[id],
        keep: () => undefined,
        wait: () => undefined,
        waiting: () => ({}),
        arrived: () => undefined,
      },
    });
    const tell = () =>
      handleCoachApplyRoute(
        { method: "POST" } as http.IncomingMessage,
        {} as http.ServerResponse,
        "/api/coach/tell",
        h.d,
      );
    await tell();
    await tell();
    expect(tells).toHaveLength(1);
    expect(h.sent.map((s) => [s.status, s.body.code])).toEqual([
      [202, undefined],
      [409, "already_told"],
    ]);
  });
});

describe("issue 3379: a Tell that never arrives isn't kept as sent", () => {
  it.each([
    ["stopped", () => Promise.resolve("stopped")],
    ["not_typed", () => Promise.resolve("not_typed")],
    ["thrown", () => Promise.reject(new Error("x"))],
  ])("%s: it can be sent again", async (_name, result) => {
    const said: Record<string, string> = {};
    const h = harness({
      readBody: () => Promise.resolve('{"id":"polling:builder"}'),
      tell: result,
      told: {
        read: () => said,
        mark: (id, at) => void (said[id] = at),
        unmark: (id) => void delete said[id],
        keep: () => undefined,
        wait: () => undefined,
        waiting: () => ({}),
        arrived: () => undefined,
      },
    });
    const tell = () =>
      handleCoachApplyRoute(
        { method: "POST" } as http.IncomingMessage,
        {} as http.ServerResponse,
        "/api/coach/tell",
        h.d,
      );
    await tell();
    await new Promise((r) => setImmediate(r));
    await tell();
    expect(h.sent.map((s) => s.status)).toEqual([202, 202]);
  });
});

describe("POST /api/coach/apply with places to read (issue 3379)", () => {
  const offers = [
    { path: "/srv/logs", shown: "/srv/logs", for: ["/srv/logs/a.log"] },
    { path: "/srv/n.md", shown: "/srv/n.md", file: true as const, for: [] },
  ];
  const rig = (over: Partial<CoachApplyDeps> = {}) => {
    const kept: unknown[] = [];
    const decided: string[] = [];
    const h = harness({
      readOffers: () => offers,
      decide: (_req, approval) => {
        decided.push(approval);
        return Promise.resolve({ ok: true });
      },
      link: (_id, approval, _at, _was, _undo, reads) =>
        void kept.push({ approval, reads }),
      ...over,
    });
    return { h, kept, decided };
  };

  it("one ask per ticked place, left for the person's Allow", async () => {
    const { h, kept, decided } = rig();
    await h.call("POST", {
      id: "subagent_opus:builder",
      reads: ["/srv/logs"],
    });
    expect(h.asked.map((a) => [a.action, a.args])).toEqual([
      ["persona_update", expect.anything()],
      [
        "agent_read_allow",
        { agent: "builder", project: "shop", path: "/srv/logs" },
      ],
    ]);
    expect(decided).toEqual(["a1"]);
    expect(kept).toEqual([
      { approval: "a1", reads: [{ approval: "a2", path: "/srv/logs" }] },
    ]);
  });

  it("snapshots the persona before the folder requests are sent", async () => {
    let persona = "base";
    const undos: unknown[] = [];
    const { h } = rig({
      undo: {
        start: (p, workspace) => ({ persona: p, workspace, before: null }),
        finish: (start) => ({ ...start, after: persona }),
        stands: () => true,
        run: () => true,
      },
      ask: (_req, b) => {
        if (b.action === "agent_read_allow") persona = "edited by a person";
        return Promise.resolve({ status: 202, body: { ok: true, id: "a1" } });
      },
      link: (_id, _approval, _at, _was, undo) => void undos.push(undo?.after),
    });
    await h.call("POST", {
      id: "subagent_opus:builder",
      reads: ["/srv/logs"],
    });
    expect(undos).toEqual(["base"]);
  });

  it("a place the finding never offered is not asked for", async () => {
    const { h } = rig();
    const { last } = await h.call("POST", {
      id: "subagent_opus:builder",
      reads: ["/etc"],
    });
    expect([last.status, last.body.code]).toEqual([400, "bad_body"]);
    expect(h.asked).toEqual([]);
  });

  it("with no persona change, only the places are asked", async () => {
    const { h, kept, decided } = rig();
    await h.call("POST", { id: "polling:builder", reads: ["/srv/n.md"] });
    expect(h.asked.map((a) => [a.action, a.args])).toEqual([
      [
        "agent_read_allow",
        { agent: "builder", project: "shop", path: "/srv/n.md", file: true },
      ],
    ]);
    expect(decided).toEqual([]);
    expect(kept).toEqual([
      { approval: "a1", reads: [{ approval: "a1", path: "/srv/n.md" }] },
    ]);
  });
});

describe("issue 3379: a Tell for an agent that isn't running", () => {
  const rig = (line: string | null) => {
    const said: Record<string, string> = {};
    const held: Record<string, string> = {};
    const h = harness({
      running: () => Promise.resolve(false),
      readBody: () => Promise.resolve('{"id":"polling:builder"}'),
      hold: () => Promise.resolve(line),
      told: {
        read: () => said,
        mark: (id, at) => void (said[id] = at),
        unmark: (id) => void delete said[id],
        keep: () => undefined,
        wait: (id, l) => void (held[id] = l),
        waiting: () => held,
        arrived: (id) => void delete held[id],
      },
    });
    const tell = () =>
      handleCoachApplyRoute(
        { method: "POST" } as http.IncomingMessage,
        { setHeader: () => undefined } as unknown as http.ServerResponse,
        "/api/coach/tell",
        h.d,
      );
    return { h, said, held, tell };
  };

  it("is kept for its next start, once", async () => {
    const { h, said, held, tell } = rig("line-1");
    await tell();
    await tell();
    expect(h.sent.map((s) => [s.status, s.body.code ?? s.body.held])).toEqual([
      [202, true],
      [409, "already_told"],
    ]);
    expect(held).toEqual({ "polling:builder": "line-1" });
    expect(Object.keys(said)).toEqual(["polling:builder"]);
  });

  it("that can't be kept isn't marked sent", async () => {
    const { h, said, tell } = rig(null);
    await tell();
    expect([h.sent[0]!.status, h.sent[0]!.body.code]).toEqual([
      409,
      "not_running",
    ]);
    expect(said).toEqual({});
  });

  it("asked twice at once, is kept once", async () => {
    const { h, tell } = rig("line-1");
    await Promise.all([tell(), tell()]);
    expect(h.sent.map((s) => s.status).sort()).toEqual([202, 409]);
  });
});
