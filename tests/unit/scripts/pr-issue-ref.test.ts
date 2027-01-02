import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const SCRIPT = path.resolve(__dirname, "../../../scripts/pr-issue-ref.mjs");

const run = (body: string | null, head = "w/1-x", labels?: string) =>
  spawnSync("node", [SCRIPT], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      PR_BODY: body ?? "",
      PR_HEAD_REF: head,
      ...(labels === undefined ? {} : { PR_LABELS: labels }),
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
    "Part of #12",
    "part of Monster-Orange/den#12",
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

  it("passes with the no-issue label, and only that label", () => {
    expect(run("", "w/1-x", '["bug","no-issue"]').status).toBe(0);
    expect(run("", "w/1-x", '["bug"]').status).toBe(1);
    expect(run("", "w/1-x", "").status).toBe(1);
    expect(run("", "w/1-x", "not json").status).toBe(1);
  });
});
