import { describe, expect, it } from "@jest/globals";
import { renderProjectColour } from "../../../src/settings/ui/settings-ui-projects.js";

type Fn = (...a: unknown[]) => unknown;
type Hooked = Fn & {
  shell: (ctx: unknown, row: unknown) => Promise<Record<string, unknown>>;
  act: (a: string, ctx: unknown, el: unknown, v: unknown) => Promise<unknown>;
};
const hooked = renderProjectColour as unknown as Hooked;
const row = { id: "workspace.colour", label: "Colour", description: "d" };
const SERVER = 'project "payments" does not exist';

function ctxOf(data: unknown, fail = false) {
  const posts: unknown[] = [];
  return {
    posts,
    ctx: {
      workspace: "payments",
      shell: {
        t: (k: string) => `t:${k}`,
        api: async (m: string, p: string, b?: unknown) => {
          if (m === "GET") {
            if (fail) throw new Error(SERVER);
            return data;
          }
          posts.push({ m, p, b });
          return { ok: true };
        },
        busyAction: (_k: string, run: Fn) => run({}),
      },
    },
  };
}

describe("a project's colour as a kit swatch", () => {
  it("draws swatches with Automatic and the saved colour", async () => {
    const { ctx } = ctxOf({
      workspaces: { payments: {} },
      projectColours: { payments: "teal" },
    });
    const r = await hooked.shell(ctx, row);
    expect(r.kind).toBe("swatch");
    expect(r.value).toBe("teal");
    expect((r.auto as { label: string }).label).toBe("t:pc.auto");
    expect((r.options as unknown[]).length).toBe(8);
  });

  it("Automatic when none is saved", async () => {
    const { ctx } = ctxOf({ workspaces: { payments: {} } });
    const r = await hooked.shell(ctx, row);
    expect(r.value).toBeNull();
    expect(typeof (r.auto as { value: string }).value).toBe("string");
  });

  it("a change saves the colour; Automatic saves null", async () => {
    const { ctx, posts } = ctxOf({ workspaces: { payments: {} } });
    await hooked.act("workspace.colour|colour", ctx, null, "gold");
    await hooked.act("workspace.colour|colour", ctx, null, null);
    expect(posts).toEqual([
      {
        m: "POST",
        p: "/api/settings",
        b: { shell: { projectColours: { payments: "gold" } } },
      },
      {
        m: "POST",
        p: "/api/settings",
        b: { shell: { projectColours: { payments: null } } },
      },
    ]);
  });

  it("a failed read shows a plain line, never the server's text", async () => {
    const { ctx } = ctxOf(null, true);
    const r = await hooked.shell(ctx, row);
    expect(r.status).toBe("t:set.ui.rowFailed");
    expect(JSON.stringify(r)).not.toContain(SERVER);
  });
});
