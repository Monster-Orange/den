import { describe, expect, it } from "@jest/globals";
import { noteRuns, owesRuns } from "../../../../src/github/watch/runs-owed.js";
import type { Watch } from "../../../../src/github/watch/watch-types.js";

const HEAD = "a1".repeat(20);

const watch = (): Watch =>
  ({
    kind: "pr",
    head: HEAD,
    phase: "ready",
    note: "",
    print: "",
  }) as unknown as Watch;

const cancelled = {
  id: 81,
  name: "ci",
  status: "completed",
  conclusion: "cancelled",
};
const going = { id: 82, name: "docs", status: "in_progress", conclusion: null };
const done = {
  id: 83,
  name: "docs",
  status: "completed",
  conclusion: "success",
};

describe("issue 3462: a run list that is not a read by head never hides a bad run", () => {
  it("a repo-wide list without the cancelled run keeps it", () => {
    const w = watch();
    noteRuns(w, [cancelled, done], true, true);
    expect(w.badRuns?.map((b) => b.id)).toEqual([81]);
    noteRuns(w, [done], true, false);
    expect(w.badRuns?.map((b) => b.id)).toEqual([81]);
  });

  it("a partial list clears the read, so the head is read again before it reports", () => {
    const w = watch();
    noteRuns(w, [cancelled, done], true, true);
    expect(owesRuns(w)).toBe(false);
    noteRuns(w, [done], false, false);
    expect(w.runsRead).toBeUndefined();
    expect(owesRuns(w)).toBe(true);
  });

  it("a list that holds the run again with a new conclusion replaces it", () => {
    const w = watch();
    noteRuns(w, [cancelled], true, true);
    noteRuns(w, [{ ...cancelled, conclusion: "success" }], true, false);
    expect(w.badRuns).toEqual([]);
  });

  it("a read by head is the one that replaces the set", () => {
    const w = watch();
    noteRuns(w, [cancelled], true, true);
    noteRuns(w, [done], true, true);
    expect(w.badRuns).toEqual([]);
    expect(w.runsRead).toBe(HEAD);
  });

  it("a read that holds a run still going is not a read", () => {
    const w = watch();
    noteRuns(w, [cancelled, going], true, true);
    expect(w.runsRead).toBeUndefined();
    expect(owesRuns(w)).toBe(true);
  });
});
