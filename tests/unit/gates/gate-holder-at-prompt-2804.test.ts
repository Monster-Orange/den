import { describe, expect, it, jest } from "@jest/globals";
import { gateHolderDeps } from "../../../src/ui/server/gate-holder.js";
import { agentInputState } from "../../../src/agents/agent-ops.js";

const deps = {};
jest.mock("../../../src/agents/agent-ops.js", () => ({
  agentInputState: jest.fn(),
  agentDialogKind: jest.fn(),
}));
jest.mock("../../../src/agents/agent-routes.js", () => ({
  webDeps: () => deps,
}));

const state = agentInputState as unknown as jest.Mock<
  (...a: unknown[]) => Promise<string>
>;

describe("the server's at-prompt check for gate grants (issue 2804)", () => {
  const waiting = new Set(["coder"]);

  it.each([
    ["idle", true],
    ["busy", false],
    ["stopped", false],
    ["missing", false],
  ])("%s answers %s", async (input, expected) => {
    state.mockResolvedValueOnce(input);
    await expect(
      gateHolderDeps(() => waiting).atPrompt("coder"),
    ).resolves.toBe(expected);
    expect(state).toHaveBeenLastCalledWith(deps, "coder", waiting);
  });
});
