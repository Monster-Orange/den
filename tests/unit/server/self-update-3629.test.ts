import { describe, expect, it } from "@jest/globals";
import type * as http from "http";
import {
  askHeld,
  createApprovalQueue,
} from "../../../src/approvals/approval-routes.js";
import { heldActions } from "../../../src/approvals/held-actions.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import { selfUpdatesNote } from "../../../src/mcp/approval-ask.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { GateStore } from "../../../src/gate/store.js";
import { slotHolders } from "../../../src/agents/worker-end.js";
import {
  pinNeedsNoBell,
  readUpdateAllowWaitMs,
  SELF_UPDATES_NOTE,
  selfUpdates,
} from "../../../src/updates/self-update.js";
import {
  updateCheck,
  type UpdateCheckDeps,
  type UpdateWait,
} from "../../../src/updates/update-check.js";

const MIN = 60_000;

function fake(over: Partial<UpdateCheckDeps> = {}) {
  let wait: UpdateWait | null = "approval";
  let behind: UpdateWait | null = null;
  let now = 0;
  const updates: { v: string; security: boolean; pastAllow?: true }[] = [];
  const logs: string[] = [];
  const d: UpdateCheckDeps = {
    running: () => "1.2.0",
    latest: async () => "1.3.0",
    pinned: () => "1.2.0",
    role: () => "lead",
    mode: () => "auto",
    cantUpdate: () => null,
    last: () => null,
    idle: async () => wait === null,
    waitWhy: async () => wait,
    waitPastAllow: async () => behind,
    allowWaitMs: () => 60 * MIN,
    now: () => now,
    log: (l) => logs.push(l),
    update: async (v, _r, o) => {
      updates.push({ v, ...o! });
      return { ok: true };
    },
    ask: () => {
      throw new Error("an automatic install asked a person");
    },
    notice: () => {
      throw new Error("an automatic install put an item in the bell");
    },
    ...over,
  };
  return {
    d,
    updates,
    logs,
    at: (m: number) => (now = m * MIN),
    set: (w: UpdateWait | null) => (wait = w),
    setBehind: (w: UpdateWait | null) => (behind = w),
  };
}

describe("issue 3629: one forgotten Allow doesn't hold an automatic update for ever", () => {
  it("waits for the set time, then updates past it, and says so in the log", async () => {
    const f = fake();
    const c = updateCheck(f.d);
    expect(await c.tick()).toMatchObject({ did: "waiting", wait: "approval" });
    f.at(59);
    expect(await c.tick()).toMatchObject({ did: "waiting", wait: "approval" });
    expect(f.updates).toEqual([]);
    f.at(60);
    expect(await c.tick()).toEqual({ did: "updating", version: "1.3.0" });
    expect(f.updates).toEqual([
      { v: "1.3.0", security: false, pastAllow: true },
    ]);
    expect(f.logs.at(-1)).toMatch(/update_allow_wait_minutes.*request is kept/);
  });

  it("past the Allow it still waits for the Den agent's turn, and for its question", async () => {
    for (const w of ["busy", "asked"] as const) {
      const f = fake();
      const c = updateCheck(f.d);
      await c.tick();
      f.at(61);
      f.setBehind(w);
      expect(await c.tick()).toMatchObject({ did: "waiting", wait: w });
      expect(f.updates).toEqual([]);
      f.setBehind(null);
      expect(await c.tick()).toMatchObject({ did: "updating" });
    }
  });

  it("the time starts again once no Allow waits, and for a newer version", async () => {
    let latest = "1.3.0";
    const f = fake({ latest: async () => latest });
    const c = updateCheck(f.d);
    await c.tick();
    f.at(50);
    f.set("busy");
    await c.tick();
    f.at(70);
    f.set("approval");
    expect(await c.tick()).toMatchObject({ did: "waiting", wait: "approval" });
    f.at(120);
    latest = "1.4.0";
    expect(await c.tick()).toMatchObject({ did: "waiting", version: "1.4.0" });
    f.at(180);
    expect(await c.tick()).toMatchObject({ did: "updating", version: "1.4.0" });
  });

  it("server_agent.update_allow_wait_minutes: 60 by default; a bad one names the key", () => {
    const read = (v?: unknown) =>
      readUpdateAllowWaitMs({
        server_agent: { update_allow_wait_minutes: v },
      } as never);
    expect(read()).toBe(60 * MIN);
    expect(read(0)).toBe(0);
    expect(read(5)).toBe(5 * MIN);
    for (const bad of [-1, "60", Number.NaN])
      expect(() => read(bad)).toThrow(
        /server_agent\.update_allow_wait_minutes/,
      );
  });
});

describe("issue 3629: which installs update themselves", () => {
  const on = {
    role: "lead" as const,
    selfUpdate: "auto" as const,
    teamVersion: "ask" as const,
    updateCheckMs: 30 * MIN,
  };
  const is = (over: object, problem: string | null = null) =>
    selfUpdates({ config: () => ({ ...on, ...over }), problem: () => problem });
  it("the lead by self_update, a follower by team_version; never with checks off or a checkout", () => {
    expect(is({})).toBe(true);
    expect(is({ selfUpdate: "ask" })).toBe(false);
    expect(is({ role: "follower" })).toBe(false);
    expect(
      is({ role: "follower", teamVersion: "auto", selfUpdate: "ask" }),
    ).toBe(true);
    expect(is({ updateCheckMs: 0 })).toBe(false);
    expect(is({}, "runs from a checkout")).toBe(false);
    expect(
      selfUpdates({
        config: () => {
          throw new Error("unreadable");
        },
        problem: () => null,
      }),
    ).toBe(false);
  });
});

describe("issue 3629: a project agent's den_update", () => {
  async function ask(version: string, auto: boolean, extra: object = {}) {
    const ran: string[] = [];
    const actions = heldActions({
      updateDen: async (v: string) => {
        ran.push(v);
        return { ok: true };
      },
      selfUpdates: () => auto,
    } as unknown as Parameters<typeof heldActions>[0]);
    const queue = createApprovalQueue(actions, () => "/nonexistent-3629");
    const req = { headers: {} } as http.IncomingMessage;
    setPrincipal(req, {
      kind: "agent",
      actor: "agent:planner",
      workspace: "north",
      grants: [],
      session: { name: "acme-north:planner" },
    } as unknown as Parameters<typeof setPrincipal>[1]);
    const r = await askHeld(
      req,
      { queue, actions },
      { action: "den_update", args: { version, reason: "a fix" }, ...extra },
    );
    return { ...r, held: queue.pending().length, ran };
  }

  it("latest on an automatic install: told Den updates itself; nothing held, nothing run", async () => {
    for (const extra of [{}, { ask: true, note: "please" }]) {
      const r = await ask("latest", true, extra);
      expect(r.held).toBe(0);
      expect(r.ran).toEqual([]);
      expect(r.status).toBe(200);
      expect(selfUpdatesNote(r.body)?.note).toBe(SELF_UPDATES_NOTE);
    }
  });

  it("any named version, or an install that asks: held as before", async () => {
    for (const [v, auto] of [
      ["0.4.44", true],
      ["0.5.0-dev.1", true],
      ["latest", false],
    ] as const) {
      const r = await ask(v, auto);
      expect([v, r.status, r.held]).toEqual([v, 202, 1]);
      expect(r.ran).toEqual([]);
      expect(selfUpdatesNote(r.body)).toBe(null);
    }
  });
});

describe("issue 3629: an update that worked puts nothing in the bell", () => {
  const pushed = {
    did: "pushed",
    version: "1.3.0",
    sha: "a".repeat(40),
  } as const;
  it("only for a clean push on an install that updates itself", () => {
    expect(pinNeedsNoBell(pushed as never, true)).toBe(true);
    expect(pinNeedsNoBell(pushed as never, false)).toBe(false);
    expect(
      pinNeedsNoBell(
        { ...pushed, why: "the checkout is behind" } as never,
        true,
      ),
    ).toBe(false);
    for (const did of ["push_failed", "commit_failed", "pr", "branch_pushed"])
      expect(pinNeedsNoBell({ ...pushed, did } as never, true)).toBe(false);
  });
});

describe("issue 3629: whose test holds a slot", () => {
  it("names the running agents whose run was granted one, never one that only waits", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3629-"));
    try {
      const store = new GateStore({
        platform: "linux",
        dir,
        load: () => 0,
        cores: () => 16,
        free: () => null,
        swap: () => null,
      });
      const ask = (id: string) =>
        store.ask({
          kind: "browser",
          who: `den · north · agent:${id}`,
          label: "e2e suite",
          pid: process.pid,
          estimateMin: 10,
          agent: true,
          actor: `agent:${id}`,
        });
      const first = ask("coder");
      ask("planner");
      expect(store.get(first.id)?.grantedAt).toBeTruthy();
      const env = { DEN_GATE_DIR: dir };
      expect(slotHolders(env, ["coder", "planner", "lead"])).toEqual(["coder"]);
      expect(slotHolders(env, ["lead"])).toEqual([]);
      store.release(first.id, { reap: false });
      expect(slotHolders(env, ["coder"])).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
