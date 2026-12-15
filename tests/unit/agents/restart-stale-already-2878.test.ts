import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import { restartLive } from "../../../src/agents/agent-config-routes.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { listedSessions } from "../../../src/sessions/session-routes.js";
import { loadWaitOf } from "../../../src/ui/server/restart-queue-service.js";
import { staleWhat } from "../../../src/agents/restart-stale-support.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const recorded: { detail?: string }[] = [];
jest.mock("../../../src/logs-audit/audit.js", () => ({
  ...(jest.requireActual("../../../src/logs-audit/audit.js") as object),
  recordAction: (_a: unknown, x: (typeof recorded)[number]) =>
    void recorded.push(x),
}));

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
  const live = await restartLive();
  for (const r of live.list())
    live.done({ id: r.id, workspace: r.workspace, outcome: "restarted" });
  await cleanupRigs();
});

async function api(r: Rig) {
  const server = http.createServer((req, res) => {
    jsonApiErrors(res, newRequestId());
    if (req.headers["x-test-person"])
      setPrincipal(req, { kind: "person", actor: "person:test" });
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    void handleAgentRoutes(req, res, p, {
      agents: r.deps,
      personaWait: { pollMs: 20 },
    }).then((handled) => {
      if (!handled) {
        res.writeHead(404);
        res.end("{}");
      }
    });
  });
  servers.push(server);
  await new Promise<void>((res) => server.listen(0, "localhost", res));
  const port = (server.address() as AddressInfo).port;
  const status = async () =>
    (await (
      await fetch(`http://localhost:${port}/api/agents/restart-status`, {
        headers: { "x-test-person": "1" },
      })
    ).json()) as Record<string, unknown>;
  const press = async () => {
    const res = await fetch(
      `http://localhost:${port}/api/agents/restart-stale`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      },
    );
    return {
      status: res.status,
      json: (await res.json()) as Record<string, unknown>,
    };
  };
  return Object.assign(press, { status });
}

async function twoStale() {
  const r = await rig();
  for (const id of ["planner", "reviewer"]) {
    const code = await cmdAgents(
      ["start", "-w", "north", "--persona", id],
      r.deps,
    );
    expect({ code, err: r.err.slice(-2) }).toEqual({ code: 0, err: [] });
    await settle();
    writeRecord(r.stateDir, {
      ...readRecord(r.stateDir, id)!,
      denVersion: "0.0.1-old",
    });
  }
  return r;
}

const ids = (x: unknown) =>
  ((x as { id: string }[] | undefined) ?? []).map((a) => a.id).sort();

const queue = async (...who: string[]) =>
  (await restartLive()).begin(
    who.map((id) => ({ id, workspace: "north", state: "turn" as const })),
  );

describe("issue 2878: Restart all when Den already queued the agents", () => {
  it("lists every stale agent as already queued when Den holds them all", async () => {
    const r = await twoStale();
    await queue("planner", "reviewer");
    const go = await (await api(r))();
    expect(go.status).toBe(202);
    expect(ids(go.json.pending)).toEqual([]);
    expect(ids(go.json.already)).toEqual(["planner", "reviewer"]);
    expect(
      (go.json.already as { state: string }[]).map((a) => a.state),
    ).toEqual(["turn", "turn"]);
  });

  it("queues the one Den doesn't hold and names both", async () => {
    const r = await twoStale();
    await queue("planner");
    const go = await (await api(r))();
    expect(ids(go.json.pending)).toEqual(["reviewer"]);
    expect(ids(go.json.already)).toEqual(["planner"]);
  });

  it("the audit line names the agent Den restarts and the one it already holds", async () => {
    const r = await twoStale();
    await queue("planner");
    recorded.length = 0;
    await (
      await api(r)
    )();
    const PLANNER = "planner (north)";
    const REVIEWER = "reviewer (north)";
    expect(
      recorded.some(
        (x) => x.detail?.includes(PLANNER) && x.detail?.includes(REVIEWER),
      ),
    ).toBe(true);
  });

  it("the restart-status answer carries a wait, null when the queue isn't paused", async () => {
    const r = await rig();
    const out = await (await api(r)).status();
    expect(Object.keys(out)).toEqual(
      expect.arrayContaining(["agents", "run", "wait"]),
    );
    expect(out.wait).toBeNull();
  });

  it("answers with two empty lists when nothing needs a restart", async () => {
    const r = await rig();
    const go = await (await api(r))();
    expect(go.status).toBe(202);
    expect(go.json.pending).toEqual([]);
    expect(go.json.already).toEqual([]);
  });
});

describe("issue 2878: what the server tells the page", () => {
  it("the sessions list marks the agents Den holds, and only those", async () => {
    const r = await twoStale();
    const c = await r.deps.connect!();
    const sessions = await c.list();
    c.close();
    const d = {
      stateDir: () => r.stateDir,
      dist: () => "acme",
      activeWorkspaces: () => ["north"],
    };
    const rows = () =>
      listedSessions(sessions, d, undefined, null).filter((x) => x.agent);
    expect(rows().every((x) => x.restartQueued === undefined)).toBe(true);
    await queue("planner");
    const held = rows()
      .filter((x) => x.restartQueued)
      .map((x) => x.agent);
    expect(held).toEqual(["planner"]);
    expect(rows().every((x) => x.toolsRestarting === undefined)).toBe(true);
  });

  it("the load wait counts the agents waiting for their tools, not the ones being resumed", () => {
    const q = (why: string[], paused: "load" | null) => ({
      pausedFor: () => paused,
      waiting: () => why.map((w, i) => ({ id: `a${i}`, why: w })),
    });
    expect(loadWaitOf(q(["tools", "resume", "tools"], "load"))).toEqual({
      why: "load",
      n: 2,
    });
    expect(loadWaitOf(q(["resume", "resume"], "load"))).toBeNull();
    expect(loadWaitOf(q(["tools"], null))).toBeNull();
  });

  it("the audit line names the agents Den restarts and the ones already queued", () => {
    const a = { id: "ana", workspace: "w" };
    const b = { id: "bo", workspace: "w" };
    const ANA = "ana (w)";
    const BO = "bo (w)";
    const both = staleWhat("base", [a], [b]);
    expect(both.includes(ANA) && both.includes(BO)).toBe(true);
    expect(both.indexOf(ANA)).toBeLessThan(both.indexOf(BO));
    const only = staleWhat("base", [], [b]);
    expect(only.includes(BO) && !only.includes(ANA)).toBe(true);
    const none = staleWhat("base", [], []);
    expect(none.includes(BO) || none.includes(ANA)).toBe(false);
    expect(none.length).toBeGreaterThan("base".length);
  });
});
