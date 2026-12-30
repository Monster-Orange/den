import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const SCRIPT = path.resolve(__dirname, "../../../scripts/pr-issue-ref.mjs");

const run = (body: string | null, head = "w/1-x") =>
  spawnSync("node", [SCRIPT], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      PR_BODY: body ?? "",
      PR_HEAD_REF: head,
    },
  });

describe("a pull request names its issue", () => {
  it.each([
    "Fixes #12",
    "text\nrefs #12\nmore",
    "Closes #3, Refs #4",
    "Resolves: #5",
    "Fixes Monster-Orange/den#12",
    "no-issue: a typo in a comment",
  ])("passes %j", (body) => {
    expect(run(body).status).toBe(0);
  });

  it.each([
    "",
    "Just a description",
    "no-issue:",
    "no-issue:   ",
    "This is related to #12",
    "Refs 12",
  ])("fails %j with the one line to write", (body) => {
    const r = run(body);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("::error::");
  });

  it.each(["train/0.4.100-dev.3", "b/main-into-queue-0499", "rel/0.4.100"])(
    "exempts the branch %s",
    (head) => {
      expect(run("", head).status).toBe(0);
    },
  );

  it("keeps a work branch under rel/ checked", () => {
    expect(run("", "rel/0.4.98-popups").status).toBe(1);
  });
});
