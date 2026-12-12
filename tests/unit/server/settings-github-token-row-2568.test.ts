import { describe, expect, it } from "@jest/globals";
import { drawGithubToken } from "../../../src/settings/ui/settings-ui-github-token.js";

const TOKEN = "fake-gh-token-row-2568-cccccccccccccccc";
const row = { id: "cli.github_token", label: "l", description: "d" };

function ctxWith(view: { set: boolean; saved: boolean }) {
  const calls: unknown[][] = [];
  const ctx = {
    data: { github_token: view },
    shell: {
      busyAction: (_k: string, run: (h: object) => unknown) => run({}),
      api: async (...a: unknown[]) => {
        calls.push(a.slice(0, 3));
        return { ok: true, github_token: { set: true, saved: true } };
      },
    },
  };
  return { ctx, calls };
}

const field = (value: string) => ({
  tagName: "FORM",
  querySelector: (q: string) => (q.includes("token") ? { value } : null),
});

describe("issue 2568: the Settings row", () => {
  it("is an empty password field, with no remove until Den saved one", () => {
    const f = drawGithubToken.shell(ctxWith({ set: false, saved: false }).ctx, row);
    expect(f.rows[0]).toMatchObject({ type: "password", value: "" });
    expect(f.attrs["data-gh-state"]).toBe("unset");
    expect(f).not.toHaveProperty("aside");
  });

  it("offers remove for a token Den saved, not for another source", () => {
    expect(
      drawGithubToken.shell(ctxWith({ set: true, saved: true }).ctx, row),
    ).toHaveProperty("aside.action", "cli.github_token|remove");
    expect(
      drawGithubToken.shell(ctxWith({ set: true, saved: false }).ctx, row),
    ).not.toHaveProperty("aside");
  });

  it("posts the typed token and keeps only set or not set", async () => {
    const { ctx, calls } = ctxWith({ set: false, saved: false });
    expect(
      await drawGithubToken.act("cli.github_token|token", ctx, field(TOKEN)),
    ).toBe(true);
    expect(calls).toEqual([
      ["POST", "/api/secrets/github-token", { token: TOKEN }],
    ]);
    expect(JSON.stringify(ctx.data)).not.toContain(TOKEN);
  });
});
