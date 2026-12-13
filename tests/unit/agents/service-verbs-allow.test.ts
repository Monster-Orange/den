import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  getRuntime,
  type LaunchInput,
} from "../../../src/shared/agents/runtimes.js";
import { DEFAULT_MCP_ACTIONS } from "../../../src/shared/den-config.js";

function permissions(denToolsAllowed: boolean) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-verbs-")),
  );
  try {
    const bin = path.join(root, "bin", "agent-cli");
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const out = getRuntime("den-claude")!.launch({
      bin,
      persona: {
        id: "planner",
        role: "r",
        prompt: "p",
        standing: true,
        tools: [],
        context: [],
        source: "/pack/planner.md",
        argv: ["{bin}"],
      },
      workspace: { name: "north", dir: path.join(root, "w") },
      agentId: "planner",
      worktree: path.join(root, "w"),
      mcp: {
        name: "acme",
        command: ["/dist/bin/acme", "mcp"],
        env: { PATH: "/usr/bin:/bin" },
        scope: "north",
      },
      filesDir: path.join(root, "agent-files", "planner"),
      stateDir: path.join(root, "home", ".acme"),
      personConfigDir: path.join(root, "proj", "config", "local"),
      allow: [],
      denToolsAllowed,
      env: { HOME: path.join(root, "home"), PATH: "/usr/bin:/bin" },
    } as unknown as LaunchInput);
    const settings = Object.entries(out.files ?? {}).find(([f]) =>
      f.endsWith("settings.json"),
    )![1];
    return (
      JSON.parse(settings) as {
        permissions: { allow?: string[]; ask?: string[] };
      }
    ).permissions;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const rule = (a: string) => `mcp__acme__${a}`;

describe("start, stop and restart never prompt (issue 2448)", () => {
  it.each([true, false])(
    "server agent %s: the service verbs are in allow and not in ask",
    (server) => {
      const p = permissions(server);
      for (const a of DEFAULT_MCP_ACTIONS) {
        expect(p.allow).toContain(rule(a));
        expect(p.ask ?? []).not.toContain(rule(a));
      }
    },
  );

  it("the server agent is still asked before the other actions", () => {
    expect(permissions(true).ask).toEqual(
      ["workspace_sync", "run_tests", "agent_resume", "agent_import"].map(rule),
    );
  });
});
