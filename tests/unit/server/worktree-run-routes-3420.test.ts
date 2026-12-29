import { describe, expect, it } from "@jest/globals";
import { endOwnRun } from "../../../src/projects/worktree-run-routes.js";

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
});
