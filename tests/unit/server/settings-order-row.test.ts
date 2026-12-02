import { describe, expect, it } from "@jest/globals";
import { PAGE_ROWS } from "../../../src/settings/ui/settings-rows-pages.js";

type Fn = (...a: unknown[]) => unknown;
type Row = {
  id: string;
  label: string;
  description: string;
  shell: Fn;
  act: Fn;
  write: Fn;
};
type Order = {
  kind: string;
  id: string;
  items: { value: string; label: string }[];
  reset?: { label: string };
};

const row = (PAGE_ROWS as unknown as Row[]).find(
  (r) => r.id === "shell.projectOrder",
)!;

function ctxOf(saved: string[] | null, reply: unknown = { ok: true }) {
  const posts: unknown[] = [];
  const ctx = {
    workspaces: ["alpha", "beta", "gamma"],
    data: { shell: { projectOrder: saved } },
    post: (body: unknown) => {
      posts.push(body);
      return Promise.resolve(reply);
    },
    shell: {
      t: (k: string) => `t:${k}`,
      lang: () => "en",
      api: (m: string, url: string) =>
        Promise.resolve(
          m === "GET" && url === "/api/workspaces"
            ? {
                workspaces: {
                  alpha: { name: "Zed" },
                  beta: { hub_project: { name: "Bee" } },
                  gamma: {},
                },
              }
            : {},
        ),
    },
  };
  return { ctx, posts };
}

describe("shell.projectOrder as a kit order row", () => {
  it("lists projects in the saved order, by the name shown", async () => {
    const { ctx } = ctxOf(["alpha", "gamma", "beta"]);
    const o = (await row.shell(ctx, row)) as Order;
    expect(o.kind).toBe("order");
    expect(o.id).toBe("shell.projectOrder");
    expect(o.items.map((x) => x.value)).toEqual(["alpha", "gamma", "beta"]);
    expect(o.items.map((x) => x.label)).toEqual(["Zed", "gamma", "Bee"]);
    expect(o.reset?.label).toBe("t:ws.order.reset");
  });

  it("a project not in the saved order slots in A to Z", async () => {
    const { ctx } = ctxOf(["gamma", "alpha"]);
    const o = (await row.shell(ctx, row)) as Order;
    expect(o.items.map((x) => x.value)).toEqual(["beta", "gamma", "alpha"]);
  });

  it("no saved order: A to Z and no reset", async () => {
    const { ctx } = ctxOf(null);
    const o = (await row.shell(ctx, row)) as Order;
    expect(o.items.map((x) => x.value)).toEqual(["beta", "gamma", "alpha"]);
    expect(o.reset).toBeUndefined();
  });

  it("a new order saves through write", async () => {
    const { ctx, posts } = ctxOf(null);
    await row.write(["alpha", "gamma", "beta"], ctx);
    expect(posts).toEqual([
      { shell: { projectOrder: ["alpha", "gamma", "beta"] } },
    ]);
  });

  it("act with a new order saves it, and a failed save throws", async () => {
    const { ctx, posts } = ctxOf(null);
    await row.act("shell.projectOrder", ctx, null, ["beta", "alpha", "gamma"]);
    expect(posts).toEqual([
      { shell: { projectOrder: ["beta", "alpha", "gamma"] } },
    ]);
    const bad = ctxOf(null, false);
    await expect(
      row.act("shell.projectOrder", bad.ctx, null, ["alpha"]),
    ).rejects.toThrow("t:set.ui.saveFailed");
  });

  it("reset saves null and redraws", async () => {
    const { ctx, posts } = ctxOf(["gamma"]);
    const again = await row.act("shell.projectOrder|reset", ctx, null);
    expect(again).toBe(true);
    expect(posts).toEqual([{ shell: { projectOrder: null } }]);
    expect(ctx.data.shell.projectOrder).toEqual([]);
  });

  it("reset that fails throws", async () => {
    const { ctx } = ctxOf(["gamma"], false);
    await expect(
      row.act("shell.projectOrder|reset", ctx, null),
    ).rejects.toThrow("t:set.ui.saveFailed");
  });
});
