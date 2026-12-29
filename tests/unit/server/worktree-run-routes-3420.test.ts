import { describe, expect, it } from "@jest/globals";
import {
  endOwnRun,
  handleWorktreeRunRoutes,
} from "../../../src/projects/worktree-run-routes.js";

function fakes() {
  const ended: string[] = [];
  const server = {
    runs: () => [
      { address: "shop/web", agent: "a-1", workspace: "p" },
      { address: "shop/api", agent: "a-2", workspace: "p" },
    ],
    end: async (address: string) => {
      ended.push(address);
      return { ok: true as const, mainBack: true };
    },
  };
  return { server, ended };
}

const me = { actor: "a-1", workspace: "p" };

describe("issue 3420: an agent ends its own worktree run", () => {
  it("ends the one it holds", async () => {
    const f = fakes();
    const r = await endOwnRun(f.server, me, "shop/web");
    expect(r).toMatchObject({ status: 200, body: { ok: true } });
    expect(f.ended).toEqual(["shop/web"]);
  });

  it("can't end another agent's, or one in another project", async () => {
    const f = fakes();
    for (const [who, service] of [
      [me, "shop/api"],
      [{ actor: "a-1", workspace: "q" }, "shop/web"],
    ] as const) {
      const r = await endOwnRun(f.server, who, service);
      expect(r).toMatchObject({
        status: 404,
        body: { ok: false, code: "no_run" },
      });
    }
    expect(f.ended).toEqual([]);
  });

  it("GET /api/worktree-runs answers the runs and their failures", async () => {
    const sent: unknown[] = [];
    await handleWorktreeRunRoutes(
      { method: "GET" } as never,
      "/api/worktree-runs",
      {
        server: { runs: () => [], failures: () => [] } as never,
        principal: null,
        readBody: async () => "",
        send: (body, status) => void sent.push([status, body]),
      },
    );
    expect(sent).toEqual([[200, { ok: true, runs: [], failures: [] }]]);
  });

  const post = async (path: string, who: "agent" | "person") => {
    const f = fakes();
    const sent: number[] = [];
    await handleWorktreeRunRoutes({ method: "POST" } as never, path, {
      server: { ...f.server, failures: () => [] } as never,
      principal:
        who === "agent"
          ? ({ kind: "agent", actor: "agent:a-1", workspace: "p" } as never)
          : ({ kind: "person", actor: "person:me" } as never),
      readBody: async () => '{"service":"shop/web"}',
      send: (_, status) => void sent.push(status),
    });
    return { sent, ended: f.ended };
  };

  it("POST /api/agents/self/worktree-runs/end is for the agent's own", async () => {
    const self = "/api/agents/self/worktree-runs/end";
    expect(await post(self, "agent")).toEqual({
      sent: [200],
      ended: ["shop/web"],
    });
    expect(await post(self, "person")).toEqual({ sent: [403], ended: [] });
  });

  it("POST /api/worktree-runs/end is the person's", async () => {
    const any = "/api/worktree-runs/end";
    expect(await post(any, "person")).toEqual({
      sent: [200],
      ended: ["shop/web"],
    });
    expect(await post(any, "agent")).toEqual({ sent: [403], ended: [] });
  });
});
