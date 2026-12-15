import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  createApprovalQueue,
  type HeldActions,
} from "../../../src/approvals/approval-routes.js";
import { tellingQueue } from "../../../src/approvals/decision-notice.js";
import { resultOf } from "../../../src/approvals/held-shape.js";
import type { Approval } from "../../../src/approvals/approvals.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

let dir = "";
const run = jest.fn(async () => ({ ok: true }));
const actions = {
  agent_create: {
    check: (a: Record<string, unknown>) => ({
      ok: true,
      args: a,
      summary: "start",
    }),
    run,
  },
} as unknown as HeldActions;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-held-start-"));
  run.mockClear();
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function start(id: string, over: Partial<AgentRecord> = {}): void {
  writeRecord(dir, {
    id,
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    cwd: dir,
    session: { backend: "den-pty", id: `s-${id}` },
    sessionName: `acme-north:${id}`,
    startedAt: new Date().toISOString(),
    ...over,
  });
}

const queue = () =>
  createApprovalQueue(actions, () => dir, {
    file: path.join(dir, "held.json"),
  });

const ask = (q: ReturnType<typeof queue>, args: Record<string, unknown> = {}) =>
  q.request({
    actor: "agent:lead",
    agent: "lead",
    action: "agent_create",
    args: { project: "north", persona: "builder", mode: "ask", ...args },
    summary: "start agent",
  });

describe("a held agent_create whose agent was started another way (issue 2123)", () => {
  it("is done, naming the running agent, and a later Allow starts nothing", async () => {
    const q = queue();
    const a = ask(q);
    start("builder");
    expect(q.get(a.id)?.state).toBe("done");
    expect(resultOf(q.get(a.id)?.result)).toMatchObject({
      ok: true,
      id: "builder",
      project: "north",
      already: "started",
    });
    expect(q.pending()).toEqual([]);
    const r = await q.decide(a.id, "allow", "person:x");
    expect(r.ok && !r.repeat).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("Allow pressed before anything looked: still starts nothing", async () => {
    const q = queue();
    const a = ask(q);
    start("builder");
    const r = await q.decide(a.id, "allow", "person:x");
    expect(r).toMatchObject({ ok: false, code: "already_decided" });
    expect(run).not.toHaveBeenCalled();
  });

  it("matches a named request by the name, whatever the id", () => {
    const q = queue();
    const a = ask(q, { name: "Scout Two" });
    start("builder");
    expect(q.get(a.id)?.state).toBe("pending");
    start("scout-two", {
      displayName: "Scout Two",
      displayNameAt: new Date().toISOString(),
    });
    expect(q.get(a.id)?.state).toBe("done");
  });

  it("stays pending for another project, persona or a differently named agent", () => {
    const q = queue();
    const a = ask(q);
    start("builder-south", { workspace: "south" });
    start("planner", { persona: "planner" });
    start("bob", {
      displayName: "Bob",
      displayNameAt: new Date().toISOString(),
    });
    expect(q.get(a.id)?.state).toBe("pending");
  });

  it("stays pending when an agent that was already there starts again", () => {
    start("builder", { stoppedAt: new Date().toISOString() });
    const q = queue();
    const a = ask(q);
    start("builder");
    expect(q.get(a.id)?.state).toBe("pending");
  });

  it("still knows what was there after a restart", () => {
    start("builder");
    const a = ask(queue());
    const after = queue();
    expect(after.get(a.id)?.state).toBe("pending");
    start("builder-2");
    expect(after.get(a.id)?.state).toBe("done");
  });

  it("tells the asking agent once, and not again after a restart", () => {
    const told: Approval[] = [];
    const teller = {
      decided: async (x: Approval) => {
        told.push(x);
        return "queued" as const;
      },
    };
    const q = tellingQueue(queue(), teller);
    const a = ask(q);
    start("builder");
    q.pending();
    q.get(a.id);
    tellingQueue(queue(), teller).get(a.id);
    expect(told.map((x) => [x.id, x.state])).toEqual([[a.id, "done"]]);
  });
});
