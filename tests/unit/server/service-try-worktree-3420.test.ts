import { describe, expect, it } from "@jest/globals";
import { heldActionsPlus } from "../../../src/agents/agent-stop-held.js";
import type { HeldActionDeps } from "../../../src/approvals/held-actions.js";

function fakes() {
  const target = {
    ok: true as const,
    address: "shop/web",
    workspace: "p",
    dir: "/w/feature",
    branch: "w/feature",
    command: "npm run dev",
    secrets: "a",
    url: "https://web.example.test",
    mainRunning: true,
  };
  const started: unknown[] = [];
  const deps = {
    serviceTarget: () => ({ ok: true, address: "shop/web" }),
    workspaceActive: () => true,
    workspaceExists: () => true,
    worktreeRun: {
      target: () => ({ ...target }),
      start: async (ask: unknown) => {
        started.push(ask);
        return { ok: true };
      },
    },
  } as unknown as HeldActionDeps;
  const action = heldActionsPlus(() => undefined, deps).service_try;
  return { action, target, started };
}

const who = { agent: "a-1", project: "p" };
const asked = { id: "h1", agent: "a-1" };
const args = { service: "shop/web", worktree: "w/feature" };

async function held(f: ReturnType<typeof fakes>) {
  const c = await f.action.check(args, who);
  if (!c.ok) throw new Error(c.error);
  return c;
}

describe("issue 3420: service_try with a worktree", () => {
  it("is for the person only, and shows folder, branch and command", async () => {
    const c = await held(fakes());
    expect(c.personOnly).toBe(true);
    expect(c.detailKeys?.map((k) => k?.key)).toEqual(
      expect.arrayContaining([
        "ap.det.service_try.folder",
        "ap.det.service_try.branch",
        "ap.det.service_try.command",
      ]),
    );
    expect(c.params).toMatchObject({
      doKey: "service_try.worktree",
      service: "shop/web",
      folder: "/w/feature",
      branch: "w/feature",
      command: "npm run dev",
    });
  });

  it("runs exactly what the card showed, for the agent that asked", async () => {
    const f = fakes();
    const c = await held(f);
    await f.action.run(c.args, asked);
    expect(f.started).toEqual([
      {
        address: "shop/web",
        workspace: "p",
        agent: "a-1",
        dir: "/w/feature",
        branch: "w/feature",
        command: "npm run dev",
      },
    ]);
  });

  it.each(["dir", "branch", "command", "secrets"] as const)(
    "runs nothing when the %s changed after asking",
    async (part) => {
      const f = fakes();
      const c = await held(f);
      f.target[part] = "other";
      expect((await f.action.check(c.args, who, { again: true })).ok).toBe(
        false,
      );
      expect(await f.action.run(c.args, asked)).toMatchObject({ ok: false });
      expect(f.started).toEqual([]);
    },
  );

  it("refuses a project that isn't the asking agent's", async () => {
    const f = fakes();
    const other = { ...args, workspace: "another" };
    expect((await f.action.check(other, who)).ok).toBe(false);
    expect((await f.action.check({ ...args, workspace: "p" }, who)).ok).toBe(
      true,
    );
    expect((await f.action.run(other, asked)) as { ok: boolean }).toMatchObject(
      { ok: false },
    );
    expect(f.started).toEqual([]);
  });
});
