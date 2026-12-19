import { describe, expect, it } from "@jest/globals";
import * as os from "os";
import * as path from "path";
import type { Persona } from "../../../src/shared/agents/personas.js";
import {
  getRuntime,
  type LaunchInput,
} from "../../../src/shared/agents/runtimes.js";

const persona: Persona = {
  id: "builder",
  role: "Builds.",
  description: "Builds.",
  category: "engineering",
  allowedCommands: [],
  origin: "builtin",
  prompt: "You build.",
  standing: true,
  tools: [],
  context: [],
  source: "/pack/builder.md",
};

const HOME = "/home/someone";

function input(over: Partial<LaunchInput> = {}): LaunchInput {
  return {
    persona,
    workspace: { name: "north", dir: "/w/north" },
    agentId: "builder",
    worktree: "/w/north",
    mcp: {
      name: "acme",
      command: ["/dist/bin/acme", "mcp"],
      env: { PATH: "/usr/bin:/bin", HOME },
      scope: "north",
    },
    filesDir: path.join(os.tmpdir(), "den-2886-inbound"),
    bin: "/bin/echo",
    env: { HOME },
    ...over,
  };
}

function settingsOf(inp: LaunchInput): Record<string, unknown> {
  const out = getRuntime("den-claude")!.launch(inp);
  const [, text] = Object.entries(out.files ?? {}).find(
    ([k]) => k.endsWith(".json") && k.includes("settings"),
  )!;
  return JSON.parse(text) as Record<string, unknown>;
}

describe("issue 2886: every agent accepts Den's messages without a held prompt", () => {
  const cases: Array<[string, Partial<LaunchInput>]> = [
    ["the persona's own mode", {}],
    ["auto-approve all (bypassPermissions)", { permission: "all" }],
    ["ask", { permission: "ask" }],
  ];
  it.each(cases)("writes crossSessionInbound accept with %s", (_name, over) => {
    expect(settingsOf(input(over)).crossSessionInbound).toBe("accept");
  });
});
