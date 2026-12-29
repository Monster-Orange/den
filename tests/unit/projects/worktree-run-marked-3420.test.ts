import { describe, expect, it } from "@jest/globals";
import { stopMarked } from "../../../src/projects/worktree-run/marked.js";

describe("issue 3420: looking for a run's processes", () => {
  it("lets the rest of Den work while it looks", async () => {
    let ticked = false;
    setImmediate(() => {
      ticked = true;
    });
    expect(await stopMarked("no-such-run")).toEqual([]);
    expect(ticked).toBe(true);
  });
});
