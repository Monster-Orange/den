import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import {
  resolveAgentsDeps,
  startAgent,
} from "../../../src/agents/agent-ops.js";
import {
  dropDeliveryState,
  startDeliveries,
  stopDeliveries,
} from "../../../src/hub-link/hub-delivery-service.js";
import { cannotResumeWords } from "../../../src/shared/agents/cannot-resume.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, settle } from "../agents/helpers/rig.js";

let mockDeps: unknown;
const mockQueue: Record<string, unknown>[] = [];
const mockAcks: { id: string; code?: unknown; body: string }[] = [];

jest.mock("../../../src/agents/agent-routes.js", () => ({
  webDeps: () => mockDeps,
}));

jest.mock("../../../src/hub-link/hub.js", () => ({
  ...(jest.requireActual("../../../src/hub-link/hub.js") as object),
  readHubConfig: () => ({ url: "http://hub.test" }),
  readHubToken: async () => "token",
  hubWhoami: async () => ({ personId: "p1", login: "tester" }),
  hubOpenDeliveryStream: async () => {
    throw new Error("no stream");
  },
  hubListDeliveries: async () => [...mockQueue],
  hubAckDelivery: async (
    _u: string,
    _t: string,
    id: string,
    body: { code?: unknown },
  ) => {
    mockAcks.push({ id, code: body.code, body: JSON.stringify(body) });
    return {};
  },
}));

const home = process.env.DEN_HOME;

afterEach(async () => {
  stopDeliveries();
  dropDeliveryState();
  jest.restoreAllMocks();
  if (home === undefined) delete process.env.DEN_HOME;
  else process.env.DEN_HOME = home;
  await cleanupRigs();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("issue 2886: a Hub message through the delivery service", () => {
  it("is refused when the stopped agent's runtime is gone", async () => {
    const r = await rig();
    process.env.DEN_HOME = r.stateDir;
    const d = resolveAgentsDeps(r.deps);
    mockDeps = d;
    await startAgent(d, { workspace: "north", persona: "planner" });
    expect(await cmdAgents(["stop", "planner"], r.deps)).toBe(0);
    r.made[0]!.exit(0);
    await settle();
    fs.rmSync(r.claude);
    mockQueue.push({
      id: "d1",
      kind: "comment",
      agent: "planner",
      project: "north",
      thread: { kind: "comment", id: "t1", url: "" },
      author: {
        id: "p1",
        login: "tester",
        name: "Tester",
        kind: "person",
        verified: "hub_session",
      },
      body: "one",
      created_at: new Date().toISOString(),
    });
    const real = Date.now.bind(Date);
    let skew = 0;
    jest.spyOn(Date, "now").mockImplementation(() => real() + skew);
    await startDeliveries({
      heartbeatSeconds: 15,
      pollSeconds: 1,
      waiting: () => new Set(),
      log: () => undefined,
    });
    const refused = () => mockAcks.some((a) => a.code === "cannot_resume");
    await wait(5_000);
    expect(refused()).toBe(false);
    skew = 61_000;
    for (let i = 0; i < 100 && !refused(); i++) await wait(200);
    expect(refused()).toBe(true);
    expect(mockAcks.find((a) => a.code === "cannot_resume")!.body).toContain(
      cannotResumeWords("Claude Code"),
    );
  }, 60_000);
});
