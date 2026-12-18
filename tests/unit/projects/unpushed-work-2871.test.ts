import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  lastFetched,
  unpushedScan,
  unpushedUnder,
  unpushedWork,
} from "../../../src/projects/unpushed-work.js";
import {
  addIgnored,
  git,
  makeRepo,
  removeRemotes,
  type Kind,
} from "./helpers/real-repos.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-2871-"));
afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  removeRemotes();
});

const work = (kind: Kind) =>
  unpushedWork(makeRepo(path.join(tmp, kind, "p"), "repo", kind));

describe("what counts as unpushed work (issue 2871)", () => {
  it("a repo whose commits and files are all pushed has none", async () => {
    expect(await work("pushed")).toBeNull();
  });

  it("counts commits on a branch that isn't checked out", async () => {
    const w = await work("otherBranch");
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

  it("counts commits on a branch with no upstream", async () => {
    const w = await work("noUpstream");
    expect(w?.commits).toBe(1);
    expect(w?.branches).toEqual([
      { branch: "feature", commits: 1, pushed: false },
    ]);
  });

  it("says whether the branch with unpushed commits has ever been pushed", async () => {
    const w = await work("ahead");
    expect(w?.commits).toBe(1);
    expect(w?.branches).toEqual([{ branch: "main", commits: 1, pushed: true }]);
  });

  it("counts a repo with no remote at all", async () => {
    expect((await work("noRemote"))?.commits).toBe(1);
  });

  it("counts modified and untracked files", async () => {
    expect(await work("uncommitted")).toMatchObject({ commits: 0, files: 2 });
  });

  it("counts a stash", async () => {
    expect(await work("stash")).toMatchObject({
      commits: 0,
      files: 0,
      stashes: 1,
    });
  });

  it("counts a repo Den couldn't read as unpushed", async () => {
    expect(await work("unreadable")).toMatchObject({
      repo: "repo",
      unreadable: true,
    });
  });
});

let ids = 0;
const fresh = (kind: Kind = "pushed") =>
  makeRepo(path.join(tmp, `case${++ids}`), "repo", kind);

describe("every kind of work the check must name (issue 2871)", () => {
  it("counts commits on a detached HEAD", async () => {
    expect(await work("detached")).toMatchObject({ commits: 1 });
  });

  it("counts a linked worktree with files not committed", async () => {
    expect(await work("worktree")).toMatchObject({ worktrees: 1 });
  });

  it("records today's limit: a branch deleted on the remote still looks pushed until a fetch", async () => {
    expect(await work("staleRemote")).toBeNull();
  });

  it("names an ignored file", async () => {
    const dir = fresh();
    addIgnored(dir, [".env"], { ".env": "SECRET=1\n" });
    expect((await unpushedWork(dir))?.ignored).toEqual([".env"]);
  });

  it("names an ignored folder once, not every file in it", async () => {
    const dir = fresh();
    addIgnored(dir, ["notes/"], { "notes/a.txt": "a", "notes/b.txt": "b" });
    expect((await unpushedWork(dir))?.ignored).toEqual(["notes/"]);
  });

  it("leaves out an ignored folder on the fixed list", async () => {
    const dir = fresh();
    addIgnored(dir, ["build/", "node_modules/", "coverage/"], {
      "build/out.js": "x",
      "node_modules/m/index.js": "x",
      "coverage/lcov.info": "x",
    });
    expect(await unpushedWork(dir)).toBeNull();
  });

  it("names a *.env*, *.pem, *.key, *.sqlite* or *.db file inside a listed folder", async () => {
    const dir = fresh();
    addIgnored(dir, ["build/"], {
      "build/ok.js": "x",
      "build/a.env.local": "x",
      "build/sub/b.pem": "x",
      "build/c.key": "x",
      "build/d.sqlite3": "x",
      "build/e.db": "x",
    });
    expect((await unpushedWork(dir))?.ignored).toEqual([
      "build/a.env.local",
      "build/c.key",
      "build/d.sqlite3",
      "build/e.db",
      "build/sub/b.pem",
    ]);
  });

  it("does not look inside node_modules or .venv for those files", async () => {
    const dir = fresh();
    addIgnored(dir, ["node_modules/", ".venv/"], {
      "node_modules/m/x.env": "x",
      ".venv/lib/y.pem": "x",
    });
    expect(await unpushedWork(dir)).toBeNull();
  });

  it("gives a listed folder git does not ignore no exception", async () => {
    const dir = fresh();
    fs.mkdirSync(path.join(dir, "dist"));
    fs.writeFileSync(path.join(dir, "dist", "out.js"), "x");
    expect(await unpushedWork(dir)).toMatchObject({ files: 1 });
  });

  it("counts a listed folder it cannot search as one it could not check", async () => {
    const dir = fresh();
    addIgnored(dir, ["build/"], { "build/a.js": "x" });
    fs.chmodSync(path.join(dir, "build"), 0o000);
    try {
      expect(await unpushedWork(dir)).toMatchObject({ unreadable: true });
    } finally {
      fs.chmodSync(path.join(dir, "build"), 0o755);
    }
  });

  it("lists every other ignored name, in order", async () => {
    const dir = fresh();
    const files = Object.fromEntries(
      [1, 2, 3, 4, 5, 6, 7].map((i) => [`f${i}.log`, "x"]),
    );
    addIgnored(dir, ["*.log"], files);
    expect((await unpushedWork(dir))?.ignored).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((i) => `f${i}.log`),
    );
  });

  it("finds a repo nested deeper than three folders", async () => {
    const outer = path.join(tmp, `deep${++ids}`);
    const deep = path.join(outer, "a", "b", "c", "d");
    makeRepo(deep, "repo", "uncommitted");
    expect((await unpushedUnder(outer)).map((w) => w.repo)).toEqual([
      path.join("a", "b", "c", "d", "repo"),
    ]);
  });

  it("counts a folder it cannot read as one it could not check", async () => {
    const outer = path.join(tmp, `locked${++ids}`);
    fs.mkdirSync(path.join(outer, "sealed"), { recursive: true });
    fs.chmodSync(path.join(outer, "sealed"), 0o000);
    try {
      const found = await unpushedUnder(outer);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ repo: "sealed", unreadable: true });
    } finally {
      fs.chmodSync(path.join(outer, "sealed"), 0o755);
    }
  });
});

const reflog = (dir: string, ref: string, lines: [number, string][]) => {
  const f = path.join(dir, ".git", "logs", "refs", "remotes", ref);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const z = "0".repeat(40);
  fs.writeFileSync(
    f,
    lines
      .map(([at, msg]) => `${z} ${z} T <t@e.invalid> ${at} +0000\t${msg}\n`)
      .join(""),
  );
};

describe("when this computer last fetched (issue 2871)", () => {
  it("counts a fresh clone as a fetch, though git writes no FETCH_HEAD", async () => {
    const dir = fresh();
    expect(fs.existsSync(path.join(dir, ".git", "FETCH_HEAD"))).toBe(false);
    const at = await lastFetched(dir);
    expect(at).not.toBeNull();
    expect(Math.abs(Date.now() - at!)).toBeLessThan(120_000);
  });

  it("uses the time of FETCH_HEAD when it is newer than the clone", async () => {
    const dir = fresh();
    reflog(dir, "origin/HEAD", [[1_700_000_000, "clone: from x"]]);
    fs.rmSync(
      path.join(dir, ".git", "logs", "refs", "remotes", "origin", "main"),
      { force: true },
    );
    const f = path.join(dir, ".git", "FETCH_HEAD");
    fs.writeFileSync(f, `${"0".repeat(40)}\t\tbranch 'main' of x\n`);
    fs.utimesSync(f, 1_700_003_600, 1_700_003_600);
    expect(await lastFetched(dir)).toBe(1_700_003_600_000);
  });

  it("does not let a push make the whole repo look freshly fetched", async () => {
    const dir = fresh();
    reflog(dir, "origin/HEAD", [[1_700_000_000, "clone: from x"]]);
    reflog(dir, "origin/main", [[1_700_009_000, "update by push"]]);
    expect(await lastFetched(dir)).toBe(1_700_000_000_000);
  });

  it("uses the push time only when there is nothing else", async () => {
    const dir = fresh();
    fs.rmSync(path.join(dir, ".git", "logs", "refs", "remotes"), {
      recursive: true,
      force: true,
    });
    reflog(dir, "origin/main", [[1_700_009_000, "update by push"]]);
    expect(await lastFetched(dir)).toBe(1_700_009_000_000);
  });

  it("is unknown for a repo that was never fetched or pushed from here", async () => {
    const dir = fresh();
    fs.rmSync(path.join(dir, ".git", "logs", "refs", "remotes"), {
      recursive: true,
      force: true,
    });
    expect(await lastFetched(dir)).toBeNull();
  });

  it("puts a clean repo whose fetch age is unknown in the box as one it could not check", async () => {
    const outer = path.join(tmp, `age${++ids}`);
    const dir = makeRepo(outer, "repo", "pushed");
    fs.rmSync(path.join(dir, ".git", "logs", "refs", "remotes"), {
      recursive: true,
      force: true,
    });
    const scan = await unpushedScan(outer);
    expect(scan.work).toHaveLength(1);
    expect(scan.work[0]).toMatchObject({ repo: "repo", unreadable: true });
  });

  it("gives the oldest fetch of all the repos in the folder", async () => {
    const outer = path.join(tmp, `oldest${++ids}`);
    const a = makeRepo(outer, "a", "pushed");
    const b = makeRepo(outer, "b", "pushed");
    reflog(a, "origin/HEAD", [[1_700_000_000, "clone: from x"]]);
    reflog(b, "origin/HEAD", [[1_700_050_000, "clone: from x"]]);
    for (const d of [a, b])
      fs.rmSync(
        path.join(d, ".git", "logs", "refs", "remotes", "origin", "main"),
        { force: true },
      );
    expect((await unpushedScan(outer)).fetchedAt).toBe(1_700_000_000_000);
  });
});

const put = (f: string, t = "x\n") => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, t);
};
const commitFile = (d: string, f: string) => {
  put(path.join(d, f));
  git(d, "add", "-f", f);
  git(d, "commit", "-m", f);
};
const folder = () => {
  const d = path.join(tmp, `rev${++ids}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const rows = async (d: string) => (await unpushedScan(d)).work;

describe("work the first version showed as clean (review of issue 2871)", () => {
  it("names a loose file in the project folder, beside a pushed repo", async () => {
    const d = folder();
    makeRepo(d, "a", "pushed");
    put(path.join(d, "notes.md"));
    put(path.join(d, ".env"));
    expect(await rows(d)).toHaveLength(1);
    expect((await rows(d))[0]).toMatchObject({ loose: [".env", "notes.md"] });
  });

  it("names a loose folder once, not every file in it", async () => {
    const d = folder();
    makeRepo(d, "a", "pushed");
    put(path.join(d, "docs", "plan.md"));
    put(path.join(d, "docs", "more.md"));
    expect((await rows(d))[0]).toMatchObject({ loose: ["docs/"] });
  });

  it("looks inside a folder that holds a repo for loose files, not at the repo", async () => {
    const d = folder();
    makeRepo(path.join(d, "group"), "a", "pushed");
    put(path.join(d, "group", "readme.txt"));
    expect((await rows(d))[0]).toMatchObject({ loose: ["group/readme.txt"] });
  });

  it("checks the project folder itself when it is a repo", async () => {
    const d = folder();
    git(d, "init");
    commitFile(d, "a.txt");
    expect(await rows(d)).toHaveLength(1);
    expect((await rows(d))[0]).toMatchObject({ commits: 1 });
  });

  const withSubmodule = () => {
    const d = folder();
    const a = makeRepo(d, "a", "pushed");
    const b = makeRepo(`${d}-x`, "b", "pushed");
    git(
      a,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      git(b, "config", "remote.origin.url"),
      "lib",
    );
    git(a, "commit", "-m", "sub");
    git(a, "push", "origin", "main");
    fs.rmSync(path.dirname(b), { recursive: true, force: true });
    return { d, lib: path.join(a, "lib") };
  };

  it("a pushed submodule is clean", async () => {
    expect(await rows(withSubmodule().d)).toEqual([]);
  });

  it("sees a commit on another branch of a submodule", async () => {
    const { d, lib } = withSubmodule();
    git(lib, "checkout", "-b", "side");
    commitFile(lib, "s.txt");
    git(lib, "checkout", "main");
    expect((await rows(d)).map((w) => w.repo)).toEqual([path.join("a", "lib")]);
  });

  it("sees a stash in a submodule", async () => {
    const { d, lib } = withSubmodule();
    put(path.join(lib, "a.txt"), "changed\n");
    git(lib, "stash");
    expect((await rows(d))[0]).toMatchObject({ stashes: 1 });
  });

  it("counts an edit to a file marked skip-worktree or assume-unchanged", async () => {
    for (const flag of ["--skip-worktree", "--assume-unchanged"]) {
      const d = folder();
      const a = makeRepo(d, "a", "pushed");
      git(a, "update-index", flag, "a.txt");
      put(path.join(a, "a.txt"), "mine\n");
      expect((await rows(d))[0]).toMatchObject({ files: 1 });
    }
  });

  it("does not count a file a sparse checkout never wrote to disk", async () => {
    const d = folder();
    const a = makeRepo(d, "a", "pushed");
    git(a, "update-index", "--skip-worktree", "a.txt");
    fs.rmSync(path.join(a, "a.txt"));
    expect(await rows(d)).toEqual([]);
  });

  it("counts a bare repo as one it could not check", async () => {
    const d = folder();
    makeRepo(d, "a", "pushed");
    const n = makeRepo(`${d}-n`, "n", "noRemote");
    git(d, "clone", "--bare", n, "keep.git");
    expect(await rows(d)).toHaveLength(1);
    expect((await rows(d))[0]).toMatchObject({
      repo: "keep.git",
      unreadable: true,
    });
  });

  it("counts a commit only a local tag holds", async () => {
    const d = folder();
    const a = makeRepo(d, "a", "pushed");
    git(a, "checkout", "--detach");
    commitFile(a, "t.txt");
    git(a, "tag", "keep");
    git(a, "checkout", "main");
    expect((await rows(d))[0]).toMatchObject({ commits: 1 });
  });

  it("counts a locked linked worktree that is not reachable as one it could not check", async () => {
    const d = folder();
    const a = makeRepo(d, "a", "pushed");
    const w = `${d}-w`;
    git(a, "worktree", "add", "--detach", w);
    git(a, "worktree", "lock", w);
    fs.renameSync(w, `${w}-away`);
    expect((await rows(d))[0]).toMatchObject({ repo: "a", unreadable: true });
  });

  it("ignores a linked worktree git calls prunable", async () => {
    const d = folder();
    const a = makeRepo(d, "a", "pushed");
    const w = `${d}-w`;
    git(a, "worktree", "add", "--detach", w);
    fs.rmSync(w, { recursive: true, force: true });
    expect(await rows(d)).toEqual([]);
  });

  it("does not let an empty FETCH_HEAD, which a failed fetch leaves, make the age younger", async () => {
    const dir = fresh();
    const old = 1_700_000_000;
    fs.writeFileSync(
      path.join(dir, ".git", "logs", "refs", "remotes", "origin", "HEAD"),
      `${"0".repeat(40)} ${"0".repeat(40)} T <t@e.invalid> ${old} +0000\tclone: from x\n`,
    );
    fs.rmSync(
      path.join(dir, ".git", "logs", "refs", "remotes", "origin", "main"),
      { force: true },
    );
    fs.writeFileSync(path.join(dir, ".git", "FETCH_HEAD"), "");
    expect(await lastFetched(dir)).toBe(old * 1000);
  });

  it("reads a Japanese file name as itself", async () => {
    const dir = fresh();
    addIgnored(dir, ["*.local"], { "メモ.local": "x" });
    expect((await unpushedWork(dir))?.ignored).toEqual(["メモ.local"]);
  });

  it("gives every row a key that changes when the work changes", async () => {
    const dir = fresh("uncommitted");
    const before = (await unpushedWork(dir))!.key;
    put(path.join(dir, "third.txt"));
    expect((await unpushedWork(dir))!.key).not.toBe(before);
    expect((await unpushedWork(dir))!.key).toBe((await unpushedWork(dir))!.key);
  });
});
