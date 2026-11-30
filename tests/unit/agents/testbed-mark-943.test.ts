import { afterEach, describe, expect, it } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import { readRecord } from "../../../src/shared/agents/records.js";
import { useTestPerson } from "../../../src/test-installs/test-person.js";
import { fixtureScopeRefusal } from "../../../src/test-installs/fixture-person.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { setPrincipal } from "../../../src/sign-in/request-guard.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

const servers: http.Server[] = [];
afterEach(async () => {
  useTestPerson(false);
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
  await cleanupRigs();
});

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);

function endOnTerm(r: Rig): void {
  r.deps.stopWaitMs = 3_000;
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
}

async function start(r: Rig, id: string, bed: boolean): Promise<void> {
  useTestPerson(bed);
  try {
    expect(
      await agents(
        r,
        "start",
        "-w",
        "north",
        "--persona",
        "planner",
        "--name",
        id,
        "--id",
        id,
      ),
    ).toBe(0);
  } finally {
    useTestPerson(false);
  }
}

async function asFixture(r: Rig): Promise<string> {
  const server = http.createServer((req, res) => {
    jsonApiErrors(res, newRequestId());
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    setPrincipal(req, { kind: "person-browser", session: "fx", fixture: true });
    void handleAgentRoutes(req, res, p, { agents: r.deps }).then((handled) => {
      if (!handled) {
        res.writeHead(404);
        res.end("{}");
      }
    });
  });
  servers.push(server);
  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("issue 943: Den marks the bed's own agents", () => {
  it("an agent started on the test-person path is marked testBed", async () => {
    const r = await rig();
    await start(r, "stub-a", true);
    expect(readRecord(r.stateDir, "stub-a")!.testBed).toBe(true);
  });

  it("a resume keeps the mark (the same agent)", async () => {
    const r = await rig();
    endOnTerm(r);
    await start(r, "stub-r", true);
    expect(await agents(r, "stop", "stub-r", "-w", "north")).toBe(0);
    expect(await agents(r, "resume", "stub-r", "-w", "north")).toBe(0);
    expect(readRecord(r.stateDir, "stub-r")!.testBed).toBe(true);
  });

  it("an agent started any other way is not", async () => {
    const r = await rig();
    await start(r, "real-a", false);
    expect(readRecord(r.stateDir, "real-a")!.testBed).toBeUndefined();
  });

  it("a start off the test-person path clears it", async () => {
    const r = await rig();
    endOnTerm(r);
    await start(r, "stub-e", true);
    expect(await agents(r, "stop", "stub-e", "-w", "north")).toBe(0);
    await start(r, "stub-e", false);
    expect(readRecord(r.stateDir, "stub-e")!.testBed).toBeUndefined();
  });
});

describe("issue 943: the mark is Den's own", () => {
  it("the fixture person's writes to an agent can't set it", async () => {
    const r = await rig();
    await start(r, "real-d", false);
    const base = await asFixture(r);
    for (const verb of ["settings", "name", "link", "mode", "persona"]) {
      await fetch(`${base}/api/workspaces/north/agents/real-d/${verb}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ testBed: true, name: "x" }),
      });
      expect(readRecord(r.stateDir, "real-d")!.testBed).toBeUndefined();
    }
  });

  it("no agent write that edits a record is on the fixture person's allow-list", () => {
    const at = (v: string) => `/api/workspaces/north/agents/a1/${v}`;
    for (const v of [
      "settings",
      "name",
      "link",
      "persona",
      "move",
      "order",
      "keep",
    ])
      expect(fixtureScopeRefusal("POST", at(v), "mutating")).toMatch(
        /fixture person/,
      );
  });
});
