import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { DenApi } from "../../../src/ui/mcp/api.js";
import type { McpScope } from "../../../src/ui/mcp/scope.js";
import { callTool } from "../../../src/mcp/tools.js";
import {
  publishDen,
  readLog,
  takeAsks,
  takeAnswers,
} from "../../../src/shared/den-ask/store.js";
import { DenAskWatch } from "../../../src/shared/den-ask/watch.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const activity: Record<string, unknown>[] = [];
const api = {
  baseUrl: "http://localhost:7777",
  async get(p: string, _q?: unknown, method?: string, body?: unknown) {
    if (p === "/api/activity" && method === "POST") {
      activity.push(body as Record<string, unknown>);
      return {};
    }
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
const as = (id: string | null): McpScope => ({
  workspace: "north",
  actor: id ? `agent:${id}` : "person:ward",
  grants: [],
});

function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-tool-"));
  tmps.push(dir);
  publishDen(dir, {
    den: "release",
    projects: [
      { project: "checker", lead: "lead-1", running: true },
      { project: "headless", running: false },
      { project: "idle", lead: "lead-2", running: false },
    ],
    at: NOW,
  });
  return dir;
}

const call = (
  tool: string,
  a: Record<string, unknown>,
  actor: string | null,
  dir: string,
  den = "mine",
) =>
  callTool(tool, a, {
    api,
    cfg,
    cli: "acme",
    scope: as(actor),
    ask: { dir, den, now: () => NOW },
  });

const base = {
  project: "checker",
  text: "stop the dev.2 run and start dev.3",
  why: "dev.3 waits behind dev.2",
};

describe("den_ask (issue 2978)", () => {
  it("an agent's ask goes to the project's lead in the other Den, and the id comes back", async () => {
    const dir = world();
    const r = await call("den_ask", base, "w1", dir);
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(r.text) as {
      ask_id: string;
      to: { den: string; lead: string };
    };
    expect(out.to).toEqual({ den: "release", lead: "lead-1" });
    const got = takeAsks(dir, "release");
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({
      id: out.ask_id,
      from: { den: "mine", agent: "w1", project: "north" },
      to: { den: "release", project: "checker", lead: "lead-1" },
      text: base.text,
      why: base.why,
    });
  });

  it("each refusal names its code, and nothing is sent", async () => {
    const dir = world();
    const cases: [Record<string, unknown>, string][] = [
      [{ ...base, project: "nope" }, "no_such_project"],
      [{ ...base, project: "headless" }, "no_lead"],
      [{ ...base, project: "idle" }, "lead_not_running"],
    ];
    for (const [a, code] of cases) {
      const r = await call("den_ask", a, "w1", dir);
      expect(r.isError).toBe(true);
      expect(r.text).toContain(code);
    }
    expect((await call("den_ask", base, "w1", dir, "release")).text).toContain(
      "own_den",
    );
    expect(takeAsks(dir, "release")).toEqual([]);
  });

  it("only an agent can ask: not_an_agent", async () => {
    const dir = world();
    const r = await call("den_ask", base, null, dir);
    expect(r.isError).toBe(true);
    expect(r.text).toContain("not_an_agent");
    expect(takeAsks(dir, "release")).toEqual([]);
  });

  it("a sent ask is in the asking Den's ask log, and a refused one in the activity log", async () => {
    const dir = world();
    activity.length = 0;
    const sent = JSON.parse((await call("den_ask", base, "w1", dir)).text) as {
      ask_id: string;
    };
    expect(readLog(dir, "mine")).toEqual([
      {
        at: NOW,
        code: "ask_sent",
        id: sent.ask_id,
        agent: "w1",
        detail: "release/checker",
      },
    ]);
    expect(activity).toEqual([]);
    await call("den_ask", { ...base, project: "nope" }, "w1", dir);
    expect(activity.map((a) => a.tool)).toEqual(["den_ask"]);
    expect(readLog(dir, "mine")).toHaveLength(1);
  });

  it("an ask bigger than the limit is refused by the schema, not sent", async () => {
    const dir = world();
    const r = await call(
      "den_ask",
      { ...base, text: "x".repeat(5_000) },
      "w1",
      dir,
    );
    expect(r.isError).toBe(true);
    expect(takeAsks(dir, "release")).toEqual([]);
  });
});

describe("den_ask_reply (issue 2978)", () => {
  it("the lead that got the ask answers it, and the answer reaches the asker's Den", async () => {
    const dir = world();
    const sent = JSON.parse((await call("den_ask", base, "w1", dir)).text) as {
      ask_id: string;
    };
    const w = new DenAskWatch({
      dir,
      den: "release",
      now: () => NOW,
      facts: () => [{ project: "checker", lead: "lead-1", running: true }],
      accepts: () => true,
      settingLink: "https://den.example.test/settings",
      type: async () => true,
      log: () => {},
    });
    await w.tick();
    const r = await call(
      "den_ask_reply",
      { ask_id: sent.ask_id, outcome: "done", text: "dev.3 is running" },
      "lead-1",
      dir,
      "release",
    );
    expect(r.isError).toBeFalsy();
    const answers = takeAnswers(dir, "mine");
    expect(answers).toHaveLength(1);
    expect(answers[0]).toMatchObject({
      id: sent.ask_id,
      outcome: "done",
      from: { den: "release", agent: "lead-1" },
      to: { den: "mine", agent: "w1" },
    });
  });

  it("someone who did not get the ask is refused with not_your_ask", async () => {
    const dir = world();
    const sent = JSON.parse((await call("den_ask", base, "w1", dir)).text) as {
      ask_id: string;
    };
    await new DenAskWatch({
      dir,
      den: "release",
      now: () => NOW,
      facts: () => [{ project: "checker", lead: "lead-1", running: true }],
      accepts: () => true,
      settingLink: "x",
      type: async () => true,
      log: () => {},
    }).tick();
    const r = await call(
      "den_ask_reply",
      { ask_id: sent.ask_id, outcome: "done", text: "x" },
      "intruder",
      dir,
      "release",
    );
    expect(r.isError).toBe(true);
    expect(r.text).toContain("not_your_ask");
  });
});
