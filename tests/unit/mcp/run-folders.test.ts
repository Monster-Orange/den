import { describe, expect, it } from "@jest/globals";
import {
  ACTION_TOOL_NAMES,
  callTool,
  type ToolContext,
} from "../../../src/mcp/tools.js";
import { DenHttpError, type DenApi } from "../../../src/ui/mcp/api.js";
import type { ResolvedMcpConfig } from "../../../src/shared/den-config.js";

const cfg: ResolvedMcpConfig = {
  actions: [...ACTION_TOOL_NAMES],
  runTestsEnvs: ["local"],
  logsRemote: false,
  approvals: true,
  features: { verify: true, releases: true },
};

const row = (service: string, repoPath: string, mode = "dev-managed") => ({
  repo: "shop",
  service,
  mode,
  repoPath,
});

function ctx(opts: {
  services?: unknown[] | "fails";
  stacks?: unknown[];
  scoped?: boolean;
}): ToolContext {
  const api: DenApi = {
    baseUrl: "http://localhost:7777",
    async get(path) {
      if (path === "/api/workspaces")
        return {
          active: ["north"],
          focus: "north",
          workspaces: { north: { services: { shop: { mode: "managed" } } } },
          resolvedDirs: { north: "/w/north", south: "/w/south" },
        };
      if (path === "/api/services") {
        if (opts.services === "fails")
          throw new DenHttpError("GET", path, 500, "broken");
        return opts.services ?? [];
      }
      if (path === "/api/stacks")
        return {
          stacks: opts.stacks ?? [],
          ...(opts.stacks?.length ? {} : { why: "none declared" }),
        };
      return {};
    },
    async stream() {
      return { events: [], lines: [], ended: "done", exitCode: 0 };
    },
  };
  return {
    api,
    cfg,
    cli: "acme",
    ...(opts.scoped === false
      ? {}
      : { scope: { workspace: "north", actor: "agent:planner" } }),
  };
}

const run = async (tool: string, c: ToolContext, env?: string) =>
  (await callTool(
    tool,
    { workspace: "north", ...(env ? { env } : {}) },
    c,
  )) as unknown;

const body = (r: unknown): Record<string, unknown> =>
  JSON.parse((r as { text: string }).text) as Record<string, unknown>;

describe("the folders stacks and services run (issue 3420)", () => {
  it("services names each folder once, and that a worktree is not run", async () => {
    const out = body(
      await run(
        "services",
        ctx({
          services: [
            row("api", "/repos/shop"),
            row("web", "/repos/shop"),
            row("job", "/den/services/jobs/main", "managed"),
          ],
        }),
      ),
    );
    expect(out.runs).toMatchObject({
      folders: ["/repos/shop", "/den/services/jobs/main"],
      worktrees: false,
    });
  });

  it("services with none to run names the project's folder", async () => {
    const out = body(await run("services", ctx({})));
    expect(out.runs).toMatchObject({
      folders: ["/w/north"],
      worktrees: false,
    });
  });

  it("an empty stacks reply names them too", async () => {
    const out = body(
      await run("stacks", ctx({ services: [row("api", "/repos/shop")] })),
    );
    expect(out.stacks).toEqual([]);
    expect(out.runs).toMatchObject({
      folders: ["/repos/shop"],
      worktrees: false,
    });
  });

  it("an empty stacks reply still answers when services can't be read", async () => {
    const out = body(await run("stacks", ctx({ services: "fails" })));
    expect(out.runs).toMatchObject({
      folders: ["/w/north"],
      worktrees: false,
    });
  });

  it("a stacks reply with stacks says nothing of folders", async () => {
    const out = body(
      await run(
        "stacks",
        ctx({ stacks: [{ name: "web", repo: "shop" }] }),
      ),
    );
    expect(out.runs).toBeUndefined();
  });

  it("services for another env says nothing of folders", async () => {
    const out = body(
      await run(
        "services",
        ctx({ services: [row("api", "/repos/shop")] }),
        "dev",
      ),
    );
    expect(out.services).toHaveLength(1);
    expect(out.runs).toBeUndefined();
  });

  it("gives a long or non-ASCII folder whole", async () => {
    const long = `/repos/${"deep/".repeat(40)}shop`;
    const accented = "/Users/zoë/プロジェクト/shop";
    const out = body(
      await run(
        "services",
        ctx({ services: [row("api", long), row("web", accented)] }),
      ),
    );
    expect(out.runs).toMatchObject({ folders: [long, accented] });
  });

  it("keeps control characters and line breaks out of a folder", async () => {
    const odd = "/repos/a\nb\rc\u001bd\u2028e\u202ef";
    const out = body(
      await run("services", ctx({ services: [row("api", odd)] })),
    );
    expect(out.runs).toMatchObject({ folders: ["/repos/a?b?c?d?e?f"] });
  });
});
