import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { callTool, type ToolContext } from "../../../src/mcp/tools.js";
import type { DenApi } from "../../../src/ui/mcp/api.js";
import { copyPersonasToHub } from "../../../src/ui/cli/personas-copy.js";

const toasts: { id: string; kind: string }[] = [];
jest.mock("../../../packages/den-ui/src/toast.js", () => ({
  showToast: (t: { id: string; kind: string }) => toasts.push(t),
}));

const g = globalThis as unknown as Record<string, unknown>;
afterEach(() => {
  delete g.window;
  delete g.document;
});

const ID = "AbCdEfGhIjKlMnOp";

describe("2474: the MCP tool", () => {
  it("raises persona_copy_all and nothing else", async () => {
    const posts: unknown[] = [];
    const api = {
      baseUrl: "http://localhost:47003",
      async get(path: string, _q: unknown, method?: string, body?: unknown) {
        if (method === "POST" && path === "/api/approvals") {
          posts.push(body);
          return { id: ID, state: "pending" };
        }
        if (path === `/api/approvals/${ID}`)
          return { id: ID, state: "pending" };
        return { ok: true };
      },
    } as unknown as DenApi;
    const ctx: ToolContext = {
      api,
      cfg: {
        actions: [],
        runTestsEnvs: ["local"],
        logsRemote: false,
        approvals: true,
      },
      cli: "acme",
      approvalWait: {
        intervalMs: 1,
        waitMs: 5,
        sleep: async () => undefined,
      },
    };
    await callTool("persona_copy_all", {}, ctx);
    expect(posts).toEqual([
      expect.objectContaining({ action: "persona_copy_all" }),
    ]);
  });
});

describe("2474: the CLI command", () => {
  const run = async (args: string[], data: Record<string, unknown>) => {
    const calls: [string, string, unknown][] = [];
    const out: string[] = [];
    const code = await copyPersonasToHub(
      args,
      (s) => out.push(s),
      async (method, path, body) => {
        calls.push([method, path, body]);
        return { status: method === "GET" ? 200 : 202, data };
      },
    );
    return { code, calls, out };
  };

  it("--dry-run only reads the plan", async () => {
    const r = await run(["--dry-run"], {
      ok: true,
      items: [{ id: "helper", action: "rename", name: "Helper (from x)" }],
    });
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.slice(0, 2))).toEqual([
      ["GET", "/api/hub/personas/copy-all"],
    ]);
    expect(r.out[0].split("\t").slice(0, 2)).toEqual(["helper", "rename"]);
  });

  it("without it raises the held write", async () => {
    const r = await run([], {
      id: ID,
      params: { plan: "helper:copy other:skip_match" },
    });
    expect(r.code).toBe(0);
    expect(r.calls).toEqual([
      ["POST", "/api/approvals", { action: "persona_copy_all", args: {} }],
    ]);
    expect(r.out.slice(0, 2)).toEqual(["helper\tcopy", "other\tskip_match"]);
  });

  it("refuses an argument it doesn't know", async () => {
    const r = await run(["--yes"], {});
    expect(r.code).toBe(2);
    expect(r.calls).toEqual([]);
  });
});
