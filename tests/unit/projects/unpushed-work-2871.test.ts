import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { unpushedWork } from "../../../src/projects/unpushed-work.js";
import { makeRepo, removeRemotes, type Kind } from "./helpers/real-repos.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-2871-"));
afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  removeRemotes();
});

const work = (kind: Kind) =>
  unpushedWork(makeRepo(path.join(tmp, kind, "p"), "repo", kind));

describe("what counts as unpushed work (issue 2871)", () => {
  it("a repo whose commits and files are all pushed has none", () => {
    expect(work("pushed")).toBeNull();
  });

  it("counts commits on a branch that isn't checked out", () => {
    const w = work("otherBranch");
    expect(w).toMatchObject({
      repo: "repo",
      commits: 2,
      files: 0,
      stashes: 0,
      unreadable: false,
    });
    expect(w?.branches).toEqual([
      { branch: "side", commits: 2, pushed: false },
    ]);
  });

  it("counts commits on a branch with no upstream", () => {
    const w = work("noUpstream");
    expect(w?.commits).toBe(1);
    expect(w?.branches).toEqual([
      { branch: "feature", commits: 1, pushed: false },
    ]);
  });

  it("says whether the branch with unpushed commits has ever been pushed", () => {
    const w = work("ahead");
    expect(w?.commits).toBe(1);
    expect(w?.branches).toEqual([{ branch: "main", commits: 1, pushed: true }]);
  });

  it("counts a repo with no remote at all", () => {
    expect(work("noRemote")?.commits).toBe(1);
  });

  it("counts modified and untracked files", () => {
    expect(work("uncommitted")).toMatchObject({ commits: 0, files: 2 });
  });

  it("counts a stash", () => {
    expect(work("stash")).toMatchObject({ commits: 0, files: 0, stashes: 1 });
  });

  it("counts a repo Den couldn't read as unpushed", () => {
    expect(work("unreadable")).toMatchObject({
      repo: "repo",
      unreadable: true,
    });
  });
});
