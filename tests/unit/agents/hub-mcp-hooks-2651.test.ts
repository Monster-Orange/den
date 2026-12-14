import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  hubMcpHooks,
  readHubMcpInit,
} from "../../../src/shared/agents/hub-mcp-connect.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
function stateDir(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-hooks-2651-"));
  dirs.push(d);
  return d;
}

describe("hubMcpHooks (issue 2651)", () => {
  it("gives the proxy the init, tools-list and use hooks", () => {
    expect(Object.keys(hubMcpHooks(stateDir())).sort()).toEqual([
      "onMcpInit",
      "onMcpToolsList",
      "onMcpUse",
    ]);
  });

  it("init alone records the answer without tools", () => {
    const dir = stateDir();
    hubMcpHooks(dir).onMcpInit("planner", { ok: true });
    const got = readHubMcpInit(dir, "planner");
    expect(got?.ok).toBe(true);
    expect(got?.tools).not.toBe(true);
  });

  it("init then tools list records tools", () => {
    const dir = stateDir();
    const hooks = hubMcpHooks(dir);
    hooks.onMcpInit("planner", { ok: true });
    hooks.onMcpToolsList("planner", { ok: true });
    const got = readHubMcpInit(dir, "planner");
    expect(got?.ok).toBe(true);
    expect(got?.tools).toBe(true);
  });

  it("a failed tools list records tools false", () => {
    const dir = stateDir();
    const hooks = hubMcpHooks(dir);
    hooks.onMcpInit("planner", { ok: true });
    hooks.onMcpToolsList("planner", { ok: false, error: "x" });
    expect(readHubMcpInit(dir, "planner")?.tools).toBe(false);
  });
});
