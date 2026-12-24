import { describe, expect, it, jest } from "@jest/globals";
import { gateHolderDeps } from "../../../src/ui/server/gate-holder.js";
import { agentInputState } from "../../../src/agents/agent-ops.js";
import { busyReasonOf } from "../../../src/agents/busy-reason.js";

jest.mock("../../../src/agents/agent-ops.js", () => ({
  agentInputState: jest.fn(),
  agentDialogKind: jest.fn(),
}));
jest.mock("../../../src/agents/agent-routes.js", () => ({
  webDeps: () => ({}),
}));
jest.mock("../../../src/agents/busy-reason.js", () => ({
  busyReasonOf: jest.fn(),
}));

const state = agentInputState as unknown as jest.Mock<
  (...a: unknown[]) => Promise<string>
>;
const reason = busyReasonOf as unknown as jest.Mock<
  (id: string) => string | null
>;

const why = async (input: string, code: string | null) => {
  state.mockResolvedValueOnce(input);
  reason.mockReturnValue(code);
  const deps = gateHolderDeps(() => new Set());
  await deps.atPrompt("coder");
  return deps.awayWhy("coder");
};

describe("why the gate reads an agent as away (issue 2976)", () => {
  it.each(["stopped", "missing"])(
    "a %s agent is named by its state, never an old busy reason",
    async (s) => {
      const said = await why(s, "turn");
      expect(said).toContain(s);
      expect(said).not.toContain("turn");
    },
  );

  it.each([
    "turn",
    "draft",
    "dialog",
    "waiting",
    "recent_output",
    "not_at_prompt",
    "unreadable",
  ])("says %s in words, not as the code", async (code) => {
    const said = await why("busy", code);
    expect(said).not.toBe(code);
    expect(said?.split(" ").length).toBeGreaterThan(2);
  });

  it("says nothing when there is no reason", async () => {
    expect(await why("busy", null)).toBeNull();
  });
});
