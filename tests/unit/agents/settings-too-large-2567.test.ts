import { describe, expect, it } from "@jest/globals";
import type { Persona } from "../../../src/shared/agents/personas.js";
import { LaunchError } from "../../../src/shared/agents/runtime.js";
import { getRuntime } from "../../../src/shared/agents/runtimes.js";
import {
  SETTINGS_LIMIT_BYTES,
  SETTINGS_TOO_LARGE,
} from "../../../src/shared/agents/settings-size.js";

const persona = (n: number): Persona => ({
  id: "planner",
  role: "r",
  description: "d",
  category: "engineering",
  allowedCommands: Array.from(
    { length: n },
    (_, i) => `cmd-${i}-${"x".repeat(60)}`,
  ),
  origin: "builtin",
  prompt: "p",
  standing: true,
  tools: [],
  context: [],
  source: "/p.md",
});

const input = (n: number) => ({
  persona: persona(0),
  allow: Array.from({ length: n }, (_, i) => `cmd-${i}-${"x".repeat(60)}`),
  workspace: { name: "north", dir: "/w/north" },
  agentId: "planner",
  worktree: "/w/north",
  mcp: {
    name: "acme",
    command: ["/d/bin/acme", "mcp"],
    env: {},
    scope: "north",
  },
  filesDir: "/tmp/den-2567-files",
  stateDir: "/home/someone/.acme",
  bin: "/bin/echo",
  env: {},
});

describe("issue 2567: a start that would pass the settings limit is refused", () => {
  it("over the limit: launch and resume both refuse with the code", () => {
    const rt = getRuntime("den-claude")!;
    const big = input(SETTINGS_LIMIT_BYTES / 40);
    for (const run of [
      () => rt.launch(big as never),
      () => rt.resume!({ ...big, resumeToken: "t" } as never),
    ]) {
      let err: unknown;
      try {
        run();
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(LaunchError);
      expect((err as Error).message.startsWith(SETTINGS_TOO_LARGE)).toBe(true);
    }
  });

  it("a normal agent launches", () => {
    expect(() =>
      getRuntime("den-claude")!.launch(input(3) as never),
    ).not.toThrow();
  });
});
