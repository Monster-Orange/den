import { afterEach, describe, expect, it } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import { restartLive } from "../../../src/agents/agent-config-routes.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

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
  return async () => {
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

  it("answers with two empty lists when nothing needs a restart", async () => {
    const r = await rig();
    const go = await (await api(r))();
    expect(go.status).toBe(202);
    expect(go.json.pending).toEqual([]);
    expect(go.json.already).toEqual([]);
  });
});
