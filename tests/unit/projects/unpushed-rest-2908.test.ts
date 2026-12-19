import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  unpushedScan,
  unpushedWork,
} from "../../../src/projects/unpushed-work.js";
import {
  addIgnored,
  git,
  makeRepo,
  removeRemotes,
} from "./helpers/real-repos.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-2908r-"));
afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  removeRemotes();
});
let ids = 0;
const folder = () => {
  const d = path.join(tmp, `c${++ids}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
};

describe("a repo inside a folder git ignores and Den leaves out (issue 2908)", () => {
  it("names a repo inside an ignored build folder", async () => {
    const repo = makeRepo(folder(), "app", "pushed");
    addIgnored(repo, ["build/"], { "build/notes.txt": "x" });
    const inner = path.join(repo, "build", "tool");
    fs.mkdirSync(inner, { recursive: true });
    git(inner, "init");
    expect((await unpushedWork(repo))?.ignored).toContain("build/tool/");
  });

  it("still leaves out an ignored build folder that holds no repo", async () => {
    const repo = makeRepo(folder(), "app", "pushed");
    addIgnored(repo, ["build/"], { "build/out.js": "x" });
    expect(await unpushedWork(repo)).toBeNull();
  });
});

describe("a bare repo (issue 2908)", () => {
  const bare = (withRemote: boolean) => {
    const d = folder();
    makeRepo(d, "a", "pushed");
    const b = path.join(d, "keep.git");
    if (withRemote) {
      const src = makeRepo(`${d}-src`, "s", "noRemote");
      git(d, "clone", "--bare", src, "keep.git");
    } else {
      fs.mkdirSync(b);
      git(b, "init", "--bare");
      const w = makeRepo(`${d}-w`, "w", "noRemote");
      git(w, "remote", "add", "origin", b);
      git(w, "push", "origin", "main");
    }
    return { d, b };
  };

  it("counts the commits of one with no remote, as work", async () => {
    const { d } = bare(false);
    const rows = (await unpushedScan(d)).work;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ repo: "keep.git", unreadable: false });
    expect(rows[0]?.commits).toBeGreaterThan(0);
  });

  it("still says it couldn't check one that has a remote, since it can't know what the remote holds", async () => {
    const { d } = bare(true);
    const rows = (await unpushedScan(d)).work;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ repo: "keep.git", unreadable: true });
  });
});
