import { describe, expect, it } from "@jest/globals";
import { sharedWith } from "../../../src/coach/shared-with.js";

const records = [
  { id: "worker", persona: "be-dev", workspace: "shop" },
  { id: "helper", persona: "be-dev", workspace: "shop" },
  { id: "elsewhere", persona: "be-dev", workspace: "other-shop" },
  { id: "ownfile", persona: "be-dev", workspace: "third" },
  { id: "outsider", persona: "other", workspace: "shop" },
];
const finding = { agent: "worker", persona: "be-dev", workspace: "shop" };

describe("which other agents an Apply changes the persona for", () => {
  it("names every agent on a machine-wide persona, in any project, with its project", () => {
    const origin = (ws: string) => (ws === "third" ? "project" : "local");
    expect(sharedWith(finding, records, origin)).toEqual([
      "elsewhere (other-shop)",
      "helper",
    ]);
  });

  it("names only the same project's agents when the persona is that project's own", () => {
    expect(sharedWith(finding, records, () => "project")).toEqual(["helper"]);
  });

  it("never names the agent itself, or an agent on another persona", () => {
    const names = sharedWith(finding, records, () => "local").join("|");
    expect(names).not.toContain("worker");
    expect(names).not.toContain("outsider");
  });

  it("is empty when the persona has no other agent", () => {
    expect(
      sharedWith(finding, [records[0]!, records[4]!], () => "local"),
    ).toEqual([]);
  });
});
