import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { ToolContext } from "../../../src/mcp/tools.js";

let tmp: string;
let was: string | undefined;

beforeAll(() => {
  was = process.env.DEN_ROOT;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stacks-declare-"));
  fs.mkdirSync(path.join(tmp, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(tmp, "config", "den.yml"),
    "github_org: TestOrg\norg:\n  id: acme\n  title: Acme\nedge:\n  org: acme\n  domain: acme.localhost\n",
  );
  process.env.DEN_ROOT = tmp;
});

afterAll(() => {
  if (was === undefined) delete process.env.DEN_ROOT;
  else process.env.DEN_ROOT = was;
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function reply(project: string, scoped: boolean) {
  const { callTool, ACTION_TOOL_NAMES } =
    await import("../../../src/mcp/tools.js");
  const { defaultReadonlyRouteDeps } =
    await import("../../../src/projects/readonly-routes.js");
  const api: ToolContext["api"] = {
    baseUrl: "http://localhost:7777",
    async get(at) {
      if (at === "/api/workspaces")
        return {
          active: [project],
          focus: project,
          workspaces: { [project]: { services: {} } },
          resolvedDirs: { [project]: path.join(tmp, project) },
        };
      if (at === "/api/services") return [];
      if (at === "/api/stacks")
        return defaultReadonlyRouteDeps.stacks({
          workspace: project,
          health: false,
        });
      return {};
    },
    async stream() {
      return { events: [], lines: [], ended: "done", exitCode: 0 };
    },
  };
  const out = await callTool(
    "stacks",
    { workspace: project },
    {
      api,
      cli: "acme",
      cfg: {
        actions: [...ACTION_TOOL_NAMES],
        runTestsEnvs: ["local"],
        logsRemote: false,
        approvals: true,
        features: { verify: true, releases: true },
      },
      ...(scoped
        ? { scope: { workspace: project, actor: "agent:planner" } }
        : {}),
    },
  );
  return (JSON.parse((out as { text: string }).text) as { why: string }).why;
}

describe("the agent's stacks reply (issue 3420)", () => {
  it.each([true, false])(
    "holds both examples for a project with no stacks (scoped: %s)",
    async (scoped) => {
      const { createWorkspace, getWorkspaceByName } =
        await import("../../../src/projects/environment-manager/workspaces.js");
      const { emptyStacksExamples } =
        await import("../../../src/projects/stacks/status.js");
      if (!getWorkspaceByName("north"))
        createWorkspace("north", { services: {} });
      const examples = [...emptyStacksExamples().matchAll(/`[^`]+`/g)];
      expect(examples).toHaveLength(2);
      const why = await reply("north", scoped);
      for (const [example] of examples) expect(why).toContain(example);
    },
  );

  it("holds none for a project that does not exist", async () => {
    expect(await reply("nowhere", false)).not.toContain("`");
  });
});
