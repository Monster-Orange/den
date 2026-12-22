import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { factsOf } from "../../../src/agents/den-ask-service.js";
import type { DenApi } from "../../../src/ui/mcp/api.js";
import type { McpScope } from "../../../src/ui/mcp/scope.js";
import { callTool } from "../../../src/mcp/tools.js";
import {
  listAnswers,
  listAsks,
  liveDens,
  publishDen,
  sendAsk,
} from "../../../src/shared/den-ask/store.js";
import { DenAskWatch } from "../../../src/shared/den-ask/watch.js";

const mockCast: {
  roles: Record<string, string>;
  running: Set<string>;
} = { roles: {}, running: new Set() };

jest.mock("../../../src/agents/rows-cli.js", () => ({
  personaLookup: () => (r: { id: string }) => ({ role: mockCast.roles[r.id] }),
}));
jest.mock("../../../src/agents/running-ids.js", () => ({
  runningAgentIds: async () => mockCast.running,
}));
jest.mock("../../../src/shared/agents/records.js", () => ({
  listRecords: () =>
    Object.keys(mockCast.roles).map((id) => ({ id, workspace: "checker" })),
}));
jest.mock("../../../src/projects/environment-manager/workspaces.js", () => ({
  readWorkspacesFile: () => ({ workspaces: { checker: {} } }),
}));

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const api = {
  baseUrl: "http://localhost:7777",
  async get(p: string, _q?: unknown, method?: string) {
    if (p === "/api/activity" && method === "POST") return {};
    if (p === "/api/workspaces")
      return { active: ["north"], focus: "north", workspaces: { north: {} } };
    throw new Error(`no API call expected: ${p}`);
  },
  async stream() {
    throw new Error("no stream here");
  },
} as unknown as DenApi;

const cfg = {
  actions: [],
  runTestsEnvs: ["local" as const],
  logsRemote: false,
  approvals: true,
};

const NOW = 1_000_000;
const as = (id: string): McpScope => ({
  workspace: "north",
  actor: `agent:${id}`,
  grants: [],
});

const call = (
  tool: string,
  a: Record<string, unknown>,
  actor: string,
  dir: string,
  den: string,
) =>
  callTool(tool, a, {
    api,
    cfg,
    cli: "acme",
    scope: as(actor),
    ask: { dir, den, now: () => NOW },
  });

const base = { project: "checker", text: "hold dev.3", why: "release tonight" };

async function world(
  roles: Record<string, string>,
  running: string[] = Object.keys(roles),
) {
  mockCast.roles = roles;
  mockCast.running = new Set(running);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-3388-"));
  tmps.push(dir);
  const typed: { agent: string; text: string }[] = [];
  const watch = (den: string, facts: () => ReturnType<typeof factsOf>) =>
    new DenAskWatch({
      dir,
      den,
      now: () => NOW,
      facts,
      accepts: () => true,
      docsLink: "docs",
      type: async (agent, text) => {
        typed.push({ agent, text });
        return true;
      },
      log: () => undefined,
    });
  const target = watch("release", () => factsOf({} as never));
  const sender = watch("mine", async () => []);
  await target.tick();
  return { dir, typed, target, sender };
}

const published = (dir: string) =>
  liveDens(dir, NOW).find((d) => d.den === "release")!.projects[0]!;

describe("issue 3388: den_ask without a lead role, and by name", () => {
  it("a project with no lead role and one running agent gets the ask, and the answer comes back", async () => {
    const w = await world({ solo: "worker", gone: "worker" }, ["solo"]);
    expect(published(w.dir)).toMatchObject({ lead: "solo", running: true });
    const sent = await call("den_ask", base, "asker", w.dir, "mine");
    expect(sent.isError).toBeFalsy();
    await w.target.tick();
    expect(w.typed.map((t) => t.agent)).toEqual(["solo"]);
    const id = listAsks(w.dir, "release");
    expect(id).toEqual([]);
    const askId = /\[den-ask (a[0-9a-f]+)\]/.exec(w.typed[0]!.text)![1]!;
    const reply = await call(
      "den_ask_reply",
      { ask_id: askId, outcome: "done", text: "held" },
      "solo",
      w.dir,
      "release",
    );
    expect(reply.isError).toBeFalsy();
    await w.sender.tick();
    expect(w.typed.map((t) => t.agent)).toEqual(["solo", "asker"]);
  });

  it("an ask that names a running agent reaches that agent, not the lead", async () => {
    const w = await world({ boss: "lead", w2: "worker" });
    const sent = await call(
      "den_ask",
      { ...base, agent: "w2" },
      "asker",
      w.dir,
      "mine",
    );
    expect(sent.isError).toBeFalsy();
    expect(listAsks(w.dir, "release")[0]!.to).toMatchObject({ lead: "w2" });
    await w.target.tick();
    expect(w.typed.map((t) => t.agent)).toEqual(["w2"]);
  });

  it("several agents and no lead gives no_lead listing the running ones, and sends nothing", async () => {
    const w = await world({ w1: "worker", w2: "worker", off: "worker" }, [
      "w1",
      "w2",
    ]);
    const res = await call("den_ask", base, "asker", w.dir, "mine");
    expect(res.isError).toBe(true);
    const out = JSON.stringify(res);
    expect(out).toContain("no_lead");
    expect(out).toContain("w1, w2");
    expect(out).not.toContain("off");
    expect(listAsks(w.dir, "release")).toEqual([]);
  });

  it("a name that is not running there is agent_not_running", async () => {
    const w = await world({ boss: "lead", off: "worker" }, ["boss"]);
    const res = await call(
      "den_ask",
      { ...base, agent: "off" },
      "asker",
      w.dir,
      "mine",
    );
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res)).toContain("agent_not_running");
    expect(listAsks(w.dir, "release")).toEqual([]);
  });

  it("a named agent that stops before delivery is refused, and the lead does not get the ask", async () => {
    const w = await world({ boss: "lead", w2: "worker" });
    await call("den_ask", { ...base, agent: "w2" }, "asker", w.dir, "mine");
    mockCast.running = new Set(["boss"]);
    await w.target.tick();
    expect(w.typed).toEqual([]);
    expect(listAnswers(w.dir, "mine").map((a) => a.code)).toEqual([
      "agent_not_running",
    ]);
  });

  it("a Den that has not updated cannot be asked by name, except for its lead", async () => {
    const w = await world({ boss: "lead" });
    publishDen(w.dir, {
      den: "release",
      projects: [{ project: "checker", lead: "boss", running: true }],
      at: NOW,
    });
    const other = await call(
      "den_ask",
      { ...base, agent: "w2" },
      "asker",
      w.dir,
      "mine",
    );
    expect(JSON.stringify(other)).toContain("cannot_name_agent");
    expect(listAsks(w.dir, "release")).toEqual([]);
    const lead = await call(
      "den_ask",
      { ...base, agent: "boss" },
      "asker",
      w.dir,
      "mine",
    );
    expect(lead.isError).toBeFalsy();
    expect(listAsks(w.dir, "release")[0]!.to).toEqual({
      den: "release",
      project: "checker",
      lead: "boss",
    });
  });

  it("an ask from a Den that has not updated still goes to today's lead", async () => {
    const w = await world({ boss: "lead", w2: "worker" });
    sendAsk(w.dir, {
      id: "old1",
      from: { den: "mine", agent: "asker", project: "north" },
      to: { den: "release", project: "checker", lead: "was-lead" },
      text: "t",
      why: "w",
      at: NOW,
    });
    await w.target.tick();
    expect(w.typed.map((t) => t.agent)).toEqual(["boss"]);
  });
});
