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

  it("--dry-run --json prints the plan's items, in either order", async () => {
    const items = [{ id: "helper", action: "copy", name: "Helper" }];
    for (const args of [
      ["--dry-run", "--json"],
      ["--json", "--dry-run"],
    ]) {
      const r = await run(args, { ok: true, items });
      expect(r.code).toBe(0);
      expect(r.calls.map((c) => c.slice(0, 2))).toEqual([
        ["GET", "/api/hub/personas/copy-all"],
      ]);
      expect(JSON.parse(r.out.join("\n"))).toEqual({ ok: true, items });
    }
  });

  it("--json prints a refusal's code and exits 1", async () => {
    const out: string[] = [];
    const code = await copyPersonasToHub(
      ["--dry-run", "--json"],
      (s) => out.push(s),
      async () => ({
        status: 409,
        data: { code: "hub_unlinked", error: "no" },
      }),
    );
    expect(code).toBe(1);
    expect(JSON.parse(out.join("\n"))).toEqual({
      ok: false,
      code: "hub_unlinked",
    });
  });

  it("--json without --dry-run prints the request and its list", async () => {
    const r = await run(["--json"], {
      id: ID,
      params: { plan: "helper:copy other:skip_match" },
    });
    expect(r.code).toBe(0);
    expect(r.calls.map((c) => c.slice(0, 2))).toEqual([
      ["POST", "/api/approvals"],
    ]);
    expect(JSON.parse(r.out.join("\n"))).toEqual({
      ok: true,
      request: ID,
      items: [
        { id: "helper", action: "copy" },
        { id: "other", action: "skip_match" },
      ],
    });
  });

  it("refuses an argument it doesn't know", async () => {
    const r = await run(["--yes"], {});
    expect(r.code).toBe(2);
    expect(r.calls).toEqual([]);
  });
});
