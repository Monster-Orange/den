import { describe, expect, it } from "@jest/globals";
import fs from "fs";
import os from "os";
import path from "path";
import { heldActionsPlus } from "../../../src/agents/agent-stop-held.js";
import { createApprovalQueue } from "../../../src/approvals/approval-routes.js";
import type { HeldActionDeps } from "../../../src/approvals/held-actions.js";

const target = {
  ok: true as const,
  address: "shop/web",
  workspace: "p",
  dir: "/w/feature",
  branch: "w/feature",
  command: "npm run dev",
  secrets: "a",
  url: null,
  mainRunning: true,
};

describe("issue 3420: Allow, through the real approval queue", () => {
  it("starts the run, and looks the folder up for the agent that asked", async () => {
    const started: unknown[] = [];
    const lookedUpFor: string[] = [];
    const actions = heldActionsPlus(() => undefined, {
      serviceTarget: () => ({ ok: true, address: "shop/web" }),
      workspaceActive: () => true,
      workspaceExists: () => true,
      worktreeRun: {
        target: async (...a: string[]) => {
          lookedUpFor.push(a[3]);
          return { ...target };
        },
        start: async (a: unknown) => {
          started.push(a);
          return { ok: true };
        },
      },
    } as unknown as HeldActionDeps);
    const card = await actions.service_try.check(
      { service: "shop/web", worktree: "w/feature" },
      { agent: "a-1", project: "p" },
    );
    if (!card.ok) throw new Error(card.error);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "q3420-"));
    const queue = createApprovalQueue(
      { service_try: actions.service_try },
      () => dir,
    );
    const asked = queue.request({
      actor: "loopback",
      agent: "a-1",
      action: "service_try",
      args: card.args,
      summary: card.summary,
      params: card.params,
      details: card.details,
    } as never);
    await queue.decide(asked.id, "allow", "person");
    expect(started).toMatchObject([{ agent: "a-1", dir: "/w/feature" }]);
    expect(new Set(lookedUpFor)).toEqual(new Set(["a-1"]));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
