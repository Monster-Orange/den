import { describe, expect, it } from "@jest/globals";
import { skippedAudit } from "../../../src/agents/update-refresh.js";

const CMD = "npm run dev";

describe("issue 2878: agents the update's restart skipped leave an audit line", () => {
  it("names each agent that waits on the person, with the reason", () => {
    const lines = skippedAudit([
      { id: "ana", workspace: "w", state: "turn" },
      {
        id: "bo",
        workspace: "w",
        state: "job",
        job: { command: CMD, minutes: 12 },
      },
      { id: "cy", workspace: "w", state: "unknown" },
    ] as never);
    expect(lines.map((l) => l.id)).toEqual(["bo", "cy"]);
    expect(lines[0]!.detail.includes("bo")).toBe(true);
    expect(lines[0]!.reason.includes(CMD)).toBe(true);
    expect(lines[1]!.reason.includes(CMD)).toBe(false);
  });

  it("is empty when every agent is queued", () => {
    expect(
      skippedAudit([{ id: "ana", workspace: "w", state: "now" }] as never),
    ).toEqual([]);
  });
});
