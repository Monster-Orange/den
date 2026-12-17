import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  removeChosen,
  unpushedForDelete,
  type CleanupTargets,
} from "../../../src/projects/workspace-delete-work.js";
import { git, makeRepo, removeRemotes } from "./helpers/real-repos.js";
import * as os from "os";

afterAll(removeRemotes);

describe("removal checks again just before it deletes (issue 2908)", () => {
  const targets = (clone: string): CleanupTargets => ({
    devManaged: [{ address: "api", cloneDir: clone }],
    denManaged: [],
  });
  const flags = (seen: string[]) => ({
    cleanupDirectory: false,
    cleanupDev: true,
    cleanupDen: false,
    deleteUnpushed: { dev: seen },
  });
  const made = (kind: "otherBranch" | "pushed") => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "den-2908-"));
    const clone = makeRepo(base, "api", kind);
    return { base, clone };
  };

  it("removes what the person saw", async () => {
    const { base, clone } = made("otherBranch");
    const t = targets(clone);
    const seen = (await unpushedForDelete("no-such-2908", t)).dev.map((w) => w.key);
    expect(await removeChosen("no-such-2908", t, flags(seen))).toBeNull();
    expect(fs.existsSync(clone)).toBe(false);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it("removes nothing when a commit lands after the list was shown, as an agent stops", async () => {
    const { base, clone } = made("otherBranch");
    const t = targets(clone);
    const seen = (await unpushedForDelete("no-such-2908", t)).dev.map((w) => w.key);
    git(clone, "commit", "--allow-empty", "-m", "made while agents stopped");
    const answer = await removeChosen("no-such-2908", t, flags(seen));
    expect([answer?.status, answer?.body.code]).toEqual([409, "unpushed_work"]);
    expect(fs.existsSync(clone)).toBe(true);
    fs.rmSync(base, { recursive: true, force: true });
  });
});
