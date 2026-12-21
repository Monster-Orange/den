import { describe, expect, it } from "@jest/globals";
import { syncRestarts } from "../../../src/updates/ui/restart-result.js";

const keyOf = (ws: string, id: string) => `${ws}/${id}`;

describe("issue 2926: the page drops a restart row the server stops reporting", () => {
  it("a key the server no longer reports is deleted, and the change is reported", () => {
    const map = new Map<
      string,
      { id: string; workspace: string; state: string }
    >([
      ["north/ana", { id: "ana", workspace: "north", state: "turn" }],
      ["north/bo", { id: "bo", workspace: "north", state: "turn" }],
    ]);
    const changed = syncRestarts(
      map,
      [{ id: "bo", workspace: "north", state: "turn" }],
      keyOf,
    );
    expect([...map.keys()]).toEqual(["north/bo"]);
    expect(changed).toBe(true);
  });

  it("an unchanged report leaves the map alone and reports no change", () => {
    const map = new Map([
      ["north/bo", { id: "bo", workspace: "north", state: "turn" }],
    ]);
    const changed = syncRestarts(
      map,
      [{ id: "bo", workspace: "north", state: "turn" }],
      keyOf,
    );
    expect([...map.keys()]).toEqual(["north/bo"]);
    expect(changed).toBe(false);
  });

  it("an empty report clears every row", () => {
    const map = new Map([
      ["north/ana", { id: "ana", workspace: "north", state: "now" }],
    ]);
    expect(syncRestarts(map, [], keyOf)).toBe(true);
    expect(map.size).toBe(0);
  });
});
