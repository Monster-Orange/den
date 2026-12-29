import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import {
  createApprovalQueue,
  handleApprovalRoutes,
  notePolicyRun,
  type HeldActions,
} from "../../../src/approvals/approval-routes.js";
import { recentActions } from "../../../src/logs-audit/audit.js";
import { mintActorToken } from "../../../src/sign-in/actor-token.js";
import {
  setPrincipal,
  type GuardResult,
  type Principal,
} from "../../../src/sign-in/request-guard.js";
import {
  bellPrefs,
  bellView,
  NotificationStore,
} from "../../../src/notifications/notifications.js";
import {
  HELD_WRITE_RISK,
  isCriticalWrite,
  policyFor,
  readPolicySetting,
  type PolicyKind,
} from "../../../src/approvals/approval-policy.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3512-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const run = (id: string, action: string) => {
  const store = new NotificationStore(dir);
  notePolicyRun(
    store,
    { id, agent: "lead", summary: "s", action, result: { ok: true } },
    "north",
  );
  return store;
};

describe("issue 3512: what already ran never interrupts", () => {
  it("the line is in the bell's history, counts nothing, and keeps Undo", () => {
    const store = run("aaaaaaaaaaaaaaaa", "setting_change");
    const v = bellView(store.list(), bellPrefs(null));
    expect(v.unread).toBe(0);
    expect(v.recent).toEqual([]);
    expect(v.updates).toEqual([
      expect.objectContaining({
        subject: "record:approval-aaaaaaaaaaaaaaaa",
        msg: expect.objectContaining({ key: "bell.m.policyRan" }),
        undo: { approval: "aaaaaaaaaaaaaaaa" },
      }),
    ]);
  });

  it("no Undo where the action has none", () => {
    const store = run("bbbbbbbbbbbbbbbb", "repo_clone");
    const n = store
      .list()
      .find((x) => x.subject === "record:approval-bbbbbbbbbbbbbbbb");
    expect(n?.undo).toBeUndefined();
  });

  it("stored auto and notify both still read", () => {
    for (const policy of ["auto", "notify"] as const)
      expect(readPolicySetting({ policy })).toEqual({ policy });
  });
});

describe("issue 3512: nothing to dismiss, and failures are listed", () => {
  const listed = (id: string, ok: boolean) => {
    const own = fs.mkdtempSync(path.join(os.tmpdir(), "den-3512-f-"));
    const store = new NotificationStore(own);
    notePolicyRun(
      store,
      {
        id,
        agent: "lead",
        summary: "s",
        action: "setting_change",
        result: ok ? { ok } : { ok, error: "boom" },
      },
      "north",
    );
    const items = store.list();
    fs.rmSync(own, { recursive: true, force: true });
    return items;
  };

  it("the line is stored already read", () => {
    expect(listed("dddddddddddddddd", true).map((n) => n.read)).toEqual([true]);
  });

  it("a long or multi-line error is one short line in the bell", () => {
    const own = fs.mkdtempSync(path.join(os.tmpdir(), "den-3512-e-"));
    const store = new NotificationStore(own);
    notePolicyRun(
      store,
      {
        id: "2222222222222222",
        agent: "lead",
        summary: "s",
        action: "repo_clone",
        result: { ok: false, error: `${"x".repeat(400)}\nsecond-line` },
      },
      "north",
    );
    const error = String(store.list()[0]?.msg?.vars.error);
    fs.rmSync(own, { recursive: true, force: true });
    expect(error.length).toBeLessThanOrEqual(120);
    expect(error).not.toContain("second-line");
  });

  it("a failed action has its own line, read, with no Undo", () => {
    const [n] = listed("eeeeeeeeeeeeeeee", false);
    expect(n).toMatchObject({
      read: true,
      msg: {
        key: "bell.m.policyFailed",
        vars: { name: "lead", what: "s", error: "boom" },
      },
    });
    expect(n?.undo).toBeUndefined();
  });
});

describe("issue 3512: every kind that may run, under auto and notify", () => {
  const routine = Object.keys(HELD_WRITE_RISK).filter(
    (a) =>
      !isCriticalWrite(a, false, undefined, "personal") &&
      policyFor(a, { mode: "personal", install: { policy: "auto" } }).kind !==
        "ask",
  );
  const actions = Object.fromEntries(
    routine.map((a) => [
      a,
      {
        check: () => ({
          ok: true as const,
          args: {},
          summary: a,
          params: {},
          details: [],
        }),
        run: async () => ({ ok: true }),
      },
    ]),
  ) as HeldActions;
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "den-3512-r-"));
  const store = new NotificationStore(state);
  const queue = createApprovalQueue(actions, () => state);
  let policy: PolicyKind = "auto";
  let server: http.Server;
  let base = "";

  beforeAll(async () => {
    mintActorToken(state, {
      agentId: "lead",
      workspace: "north",
      sessionName: "acme-north:lead",
    });
    server = http.createServer((req, res) => {
      const p: Principal = {
        kind: "agent",
        actor: "agent:lead",
        workspace: "north",
        grants: [],
        session: { name: "acme-north:lead" },
      };
      setPrincipal(req, p);
      const guard = {
        ok: true,
        principal: p,
        via: "loopback",
        beyond: false,
        session: null,
      } as unknown as Extract<GuardResult, { ok: true }>;
      void handleApprovalRoutes(
        req,
        res,
        new URL(req.url!, "http://x").pathname,
        guard,
        {
          queue,
          actions,
          enabled: () => true,
          installMode: () => "personal",
          policy: (action, _project, widens) =>
            policyFor(action, {
              widens,
              mode: "personal",
              install: { policy },
            }),
          notify: (a, project) => notePolicyRun(store, a, project),
        },
      );
    });
    await new Promise<void>((r) => server.listen(0, "localhost", r));
    base = `http://localhost:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(state, { recursive: true, force: true });
  });

  it.each(["auto", "notify"] as const)(
    "%s: runs, waits on nobody, and writes the history line",
    async (chosen) => {
      policy = chosen;
      expect(routine.length).toBeGreaterThan(5);
      for (const action of routine) {
        const r = (await fetch(`${base}/api/approvals`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action }),
        }).then((x) => x.json())) as { id: string; state: string };
        expect([action, r.state]).toEqual([action, "done"]);
        expect(queue.pending()).toEqual([]);
        expect([
          action,
          store.list().filter((n) => n.subject === `record:approval-${r.id}`)
            .length,
        ]).toEqual([action, 1]);
        expect([
          action,
          recentActions().filter(
            (e) => e.verb === "approval-decide" && e.detail.includes(r.id),
          ).length,
        ]).toEqual([action, 1]);
      }
      expect(bellView(store.list(), bellPrefs(null)).unread).toBe(0);
    },
  );

  it.each([
    ["returns ok: false", async () => ({ ok: false, error: "boom" })],
    [
      "throws",
      async () => {
        throw new Error("boom");
      },
    ],
  ])("an action that %s still gets its line", async (_how, failing) => {
    policy = "auto";
    const held = actions[routine[0]!]!;
    const run = held.run;
    held.run = failing;
    const r = (await fetch(`${base}/api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: routine[0] }),
    }).then((x) => x.json())) as { id: string };
    held.run = run;
    expect(
      store.list().find((n) => n.subject === `record:approval-${r.id}`)?.msg
        ?.key,
    ).toBe("bell.m.policyFailed");
  });

  it("a slow action waits on nobody while it runs", async () => {
    policy = "auto";
    const slow = routine[0]!;
    let release = () => {};
    let started = () => {};
    const running = new Promise<void>((r) => (started = r));
    const held = actions[slow]!;
    const run = held.run;
    held.run = async () => {
      started();
      await new Promise<void>((r) => (release = r));
      return { ok: true };
    };
    const reply = fetch(`${base}/api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: slow }),
    });
    await running;
    expect(queue.pending()).toEqual([]);
    release();
    await reply;
    held.run = run;
  });
});
