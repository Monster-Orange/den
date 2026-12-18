import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { DenApi } from "../../../src/ui/mcp/api.js";
import type { McpScope } from "../../../src/ui/mcp/scope.js";
import { callTool } from "../../../src/mcp/tools.js";
import type { AgentFact } from "../../../src/hub-link/journal-reach.js";
import {
  appendJournal,
  type JournalEntry,
} from "../../../src/hub-link/hub-delivery-journal.js";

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

const AGENTS: AgentFact[] = [
  { id: "lead-a", workspace: "alpha", role: "lead" },
  { id: "worker-a", workspace: "alpha", role: "worker" },
  { id: "worker-b", workspace: "beta", role: "worker" },
  { id: "lead-b", workspace: "beta", role: "orchestrator" },
  { id: "server", workspace: "server", role: "overseer" },
];

const at = (min: number) =>
  new Date(Date.parse("2026-12-17T18:00:00Z") + min * 60_000).toISOString();

const SECRET = "https://hub.example/thread/secret-url";

const ENTRIES: JournalEntry[] = [
  {
    at: at(0),
    id: "w1",
    agent: "worker-a",
    outcome: "received",
    kind: "comment",
    thread: "t-9",
    url: SECRET,
  },
  { at: at(1), id: "w1", agent: "worker-a", outcome: "typed" },
  { at: at(2), id: "w2", agent: "worker-b", outcome: "typed" },
  { at: at(3), id: "l1", agent: "lead-a", outcome: "typed" },
];

function install() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-journal3043-"));
  tmps.push(dir);
  for (const e of ENTRIES)
    appendJournal(path.join(dir, "hub", "deliveries.jsonl"), e);
  return dir;
}

const as = (id: string): McpScope => ({
  workspace: "north",
  actor: `agent:${id}`,
  grants: [],
});

const call = (a: Record<string, unknown>, id: string, dir = install()) =>
  callTool("delivery_journal", a, {
    api,
    cfg,
    cli: "acme",
    install: dir,
    scope: as(id),
    agents: async () => AGENTS,
  });

const outcomes = (text: string) =>
  (JSON.parse(text) as { events: { outcome: string }[] }).events.map(
    (e) => e.outcome,
  );

describe("a lead reads its project's agents' delivery journal (issue 3043)", () => {
  it("a lead gets the rows of a member of its own project", async () => {
    const r = await call({ agent: "worker-a" }, "lead-a");
    expect(r.isError).toBeFalsy();
    expect(outcomes(r.text).sort()).toEqual(["received", "typed"]);
  });

  it("a lead asking for no agent still gets its own rows, as before", async () => {
    const r = await call({}, "lead-a");
    expect(outcomes(r.text)).toEqual(["typed"]);
    const own = await call({ agent: "lead-a" }, "lead-a");
    expect(outcomes(own.text)).toEqual(["typed"]);
  });

  it("a lead of another project is refused, and the refusal is recorded", async () => {
    activity.length = 0;
    const r = await call({ agent: "worker-b" }, "lead-a");
    expect(r.isError).toBe(true);
    expect(activity.map((a) => a.tool)).toEqual(["delivery_journal"]);
  });

  it("a member reading its lead is refused and recorded", async () => {
    activity.length = 0;
    const r = await call({ agent: "lead-a" }, "worker-a");
    expect(r.isError).toBe(true);
    expect(activity).toHaveLength(1);
  });

  it("a member reading a peer is refused", async () => {
    const r = await call({ agent: "lead-a" }, "worker-b");
    expect(r.isError).toBe(true);
  });

  it("an agent the directory does not know is refused, never an empty page", async () => {
    const r = await call({ agent: "ghost" }, "lead-a");
    expect(r.isError).toBe(true);
  });

  it("the server agent (the overseer) reads any project's agent", async () => {
    const a = await call({ agent: "worker-a" }, "server");
    const b = await call({ agent: "worker-b" }, "server");
    expect(a.isError).toBeFalsy();
    expect(outcomes(b.text)).toEqual(["typed"]);
  });

  it("what a lead gets back has no message text, link or thread id", async () => {
    const r = await call({ agent: "worker-a", delivery_id: "w1" }, "lead-a");
    expect(r.text).not.toContain(SECRET);
    expect(r.text).not.toContain("t-9");
    const events = (JSON.parse(r.text) as { events: object[] }).events;
    for (const e of events)
      expect(
        Object.keys(e).every((k) =>
          ["at", "outcome", "kind", "version", "why"].includes(k),
        ),
      ).toBe(true);
  });
});
