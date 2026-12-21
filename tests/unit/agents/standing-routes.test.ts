import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import { handleStandingRoutes } from "../../../src/agents/standing-routes.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  conversationsFile,
  readRecord,
  writeRecord,
} from "../../../src/shared/agents/records.js";
import { readPocs, setPoc } from "../../../src/shared/agents/standing.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) s.close();
  await cleanupRigs();
});

async function two(): Promise<Rig> {
  const r = await rig();
  for (const id of ["be-dev", "planner"])
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", id], r.deps),
    ).toBe(0);
  return r;
}

async function api(r: Rig, asAgent = false) {
  const server = http.createServer((req, res) => {
    jsonApiErrors(res, newRequestId());
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    if (asAgent)
      setPrincipal(req, {
        kind: "agent",
        actor: "agent:be-dev",
        workspace: "north",
        grants: [],
        session: { name: "s" },
      });
    void handleStandingRoutes(req, res, p, { agents: r.deps });
  });
  servers.push(server);
  await new Promise<void>((res) => server.listen(0, "localhost", res));
  const port = (server.address() as AddressInfo).port;
  return async (method: string, body?: unknown) => {
    const res = await fetch(
      `http://localhost:${port}/api/workspaces/north/standing`,
      {
        method,
        headers: { "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    return { status: res.status, json: (await res.json()) as any };
  };
}

describe("a project's standing agents over the web (issue 2435)", () => {
  it("lists only standing agents, each with its session count, and no point of contact at first", async () => {
    const r = await two();
    const res = await (await api(r))("GET");
    expect(res.status).toBe(200);
    expect(res.json.poc).toBeNull();
    expect(res.json.agents.map((a: any) => [a.id, a.session])).toEqual([
      ["planner", 1],
    ]);
    expect(res.json.agents[0].sessions.map((s: any) => s.n)).toEqual([1]);
  });

  it("says why each earlier session ended", async () => {
    const r = await two();
    const rec = readRecord(r.stateDir, "planner")!;
    writeRecord(r.stateDir, {
      ...rec,
      resumeToken: "second",
      rotations: [
        {
          at: "2026-11-10T00:00:00.000Z",
          reason: "context",
          compactions: 0,
          conversation: "first",
        },
      ],
    });
    fs.writeFileSync(
      conversationsFile(r.stateDir, "planner"),
      JSON.stringify([
        { id: "first", from: "2026-11-09T00:00:00.000Z", why: "start" },
        { id: "second", from: "2026-11-10T00:00:00.000Z", why: "rotation" },
      ]),
    );
    const [agent] = (await (await api(r))("GET")).json.agents;
    expect(agent.session).toBe(2);
    expect(agent.sessions.map((s: any) => [s.n, s.why])).toEqual([
      [1, "context"],
      [2, undefined],
    ]);
  });

  it("a person sets and clears the point of contact", async () => {
    const r = await two();
    const call = await api(r);
    expect((await call("PUT", { agent: "planner" })).status).toBe(200);
    expect(readPocs(r.stateDir)).toEqual({ north: "planner" });
    expect((await call("GET")).json.poc).toBe("planner");
    expect((await call("PUT", { agent: null })).status).toBe(200);
    expect(readPocs(r.stateDir)).toEqual({});
  });

  it("a point of contact that has been removed reads as none", async () => {
    const r = await two();
    const call = await api(r);
    setPoc(r.stateDir, "north", "gone");
    const res = await call("GET");
    expect(res.json.poc).toBeNull();
  });

  it("refuses a field it doesn't know, and changes nothing", async () => {
    const r = await two();
    const res = await (await api(r))("PUT", { agent: "planner", foo: 1 });
    expect([res.status, res.json.ok]).toEqual([400, false]);
    expect(readPocs(r.stateDir)).toEqual({});
  });

  it("refuses an agent that is not standing", async () => {
    const r = await two();
    const res = await (await api(r))("PUT", { agent: "be-dev" });
    expect([res.status >= 400, res.json.code]).toEqual([true, "not_standing"]);
    expect(readPocs(r.stateDir)).toEqual({});
  });

  it("refuses an agent's request to set it", async () => {
    const r = await two();
    const res = await (await api(r, true))("PUT", { agent: "planner" });
    expect(res.status).toBe(403);
    expect(readPocs(r.stateDir)).toEqual({});
  });
});
