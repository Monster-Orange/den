import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const HOOK = path.resolve("src/shared/agents/guardrails/worktree-read.mjs");

let dir = "";
let repo = "";
let tree = "";

const env = {
  PATH: process.env.PATH,
  HOME: "",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
};
const git = (...args: string[]) =>
  execFileSync("git", ["-C", repo, ...args], {
    env,
    stdio: "pipe",
    timeout: 20_000,
  });

const file = (at: string) => {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, "x\n");
  return at;
};

function decide(tool_name: string, tool_input: Record<string, unknown>) {
  const out = execFileSync(process.execPath, [HOOK, "--repo", repo], {
    env,
    input: JSON.stringify({ tool_name, tool_input, cwd: repo }),
    encoding: "utf8",
    timeout: 20_000,
  });
  return out
    ? (JSON.parse(out).hookSpecificOutput.permissionDecision as string)
    : null;
}

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "wtr-")));
  env.HOME = path.join(dir, "home");
  repo = path.join(dir, "app");
  tree = path.join(dir, "app-feature");
  fs.mkdirSync(repo);
  git("init", "-q", "-b", "main");
  file(path.join(repo, "a.txt"));
  git("add", "a.txt");
  git(
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "a",
  );
  git("worktree", "add", "-q", tree, "-b", "feature");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("an agent reads its project's git worktrees (#3379)", () => {
  it("allows Read, Grep and Glob in a registered worktree", () => {
    expect(decide("Read", { file_path: path.join(tree, "a.txt") })).toBe(
      "allow",
    );
    expect(decide("Grep", { pattern: "x", path: tree })).toBe("allow");
    expect(decide("Glob", { pattern: "**/*.txt", path: tree })).toBe("allow");
  });

  it("says nothing about an unregistered folder with a similar name", () => {
    const other = file(path.join(dir, "app-feature2", "a.txt"));
    expect(decide("Read", { file_path: other })).toBeNull();
  });

  it("never allows a write to a worktree", () => {
    const at = path.join(tree, "a.txt");
    for (const tool of ["Write", "Edit", "Bash"])
      expect(decide(tool, { file_path: at, command: "rm a" })).toBeNull();
  });

  it("stops allowing once git no longer lists the worktree", () => {
    const at = path.join(tree, "a.txt");
    git("worktree", "remove", "--force", tree);
    file(at);
    expect(decide("Read", { file_path: at })).toBeNull();
  });

  it("does not believe a registry entry the folder does not point back to", () => {
    const private_ = file(path.join(dir, "private", "key.txt"));
    fs.writeFileSync(
      path.join(repo, ".git", "worktrees", "app-feature", "gitdir"),
      path.join(dir, "private", ".git") + "\n",
    );
    expect(decide("Read", { file_path: private_ })).toBeNull();
  });

  it("does not follow a link or a pattern out of a worktree", () => {
    const outside = file(path.join(dir, "outside", "o.txt"));
    fs.symlinkSync(outside, path.join(tree, "link.txt"));
    expect(
      decide("Read", { file_path: path.join(tree, "link.txt") }),
    ).toBeNull();
    expect(decide("Glob", { pattern: "../outside/*", path: tree })).toBeNull();
    expect(
      decide("Glob", { pattern: `${dir}/outside/*`, path: tree }),
    ).toBeNull();
  });
});

describe("a folder or file the person allowed (issue 3379)", () => {
  const ask = (args: string[], tool: string, at: Record<string, unknown>) =>
    execFileSync(process.execPath, [HOOK, ...args], {
      env,
      input: JSON.stringify({ tool_name: tool, tool_input: at, cwd: repo }),
      encoding: "utf8",
      timeout: 20_000,
    });
  const read = (args: string[], at: string) =>
    ask(args, "Read", { file_path: at });

  it("reads inside an allowed folder, and that one allowed file only", () => {
    const log = file(path.join(dir, "logs", "a.log"));
    const one = file(path.join(dir, "down", "one.md"));
    const two = file(path.join(dir, "down", "two.md"));
    const args = ["--allow", path.dirname(log), "--allow", one];
    expect(read(args, log)).toContain('"allow"');
    expect(read(args, one)).toContain('"allow"');
    expect(read(args, two)).toBe("");
    expect(ask(args, "Write", { file_path: log })).toBe("");
  });

  it("never a secret file, or a link that leaves the folder", () => {
    const env_ = file(path.join(dir, "logs", ".env"));
    const out = file(path.join(dir, "secret", "x.txt"));
    fs.symlinkSync(out, path.join(dir, "logs", "link.txt"));
    const args = ["--allow", path.join(dir, "logs")];
    expect(read(args, env_)).toBe("");
    expect(read(args, path.join(dir, "logs", "link.txt"))).toBe("");
  });

  const grep = (args: string[], at: Record<string, unknown>) => {
    const out = ask(args, "Grep", { pattern: "x", ...at });
    return out
      ? (JSON.parse(out).hookSpecificOutput.permissionDecision as string)
      : null;
  };

  it.each([{}, { glob: ".env" }, { output_mode: "content" }])(
    "denies a Grep of a folder that holds a secret file anywhere below: %j",
    (more) => {
      const logs = path.join(dir, "logs");
      file(path.join(logs, "a.log"));
      file(path.join(logs, "deep", "er", ".env"));
      const args = ["--allow", logs];
      expect(grep(args, { path: logs, ...more })).toBe("deny");
    },
  );

  it("still greps a file, and a folder with no secret file in it", () => {
    const logs = path.join(dir, "logs");
    const log = file(path.join(logs, "ok", "a.log"));
    file(path.join(logs, "id_rsa"));
    const args = ["--allow", logs];
    expect(grep(args, { path: log })).toBe("allow");
    expect(grep(args, { path: path.dirname(log) })).toBe("allow");
  });

  const anyCase = fs.existsSync(__filename.toUpperCase()) ? it : it.skip;

  anyCase("matches an allowed folder typed in another letter case", () => {
    const log = file(path.join(dir, "logs", "a.log"));
    expect(read(["--allow", path.join(dir, "LOGS")], log)).toContain('"allow"');
  });
});

describe("a grant or a repo pointed somewhere else (issue 3424)", () => {
  const read = (args: string[], at: string) =>
    execFileSync(process.execPath, [HOOK, ...args], {
      env,
      input: JSON.stringify({
        tool_name: "Read",
        tool_input: { file_path: at },
        cwd: repo,
      }),
      encoding: "utf8",
      timeout: 20_000,
    });

  it("refuses an allowed folder that has become a link elsewhere", () => {
    const logs = path.join(dir, "logs");
    file(path.join(logs, "a.log"));
    const out = file(path.join(dir, "private", "a.log"));
    fs.rmSync(logs, { recursive: true });
    fs.symlinkSync(path.dirname(out), logs);
    expect(read(["--allow", logs], path.join(logs, "a.log"))).toBe("");
    expect(read(["--allow", logs], out)).toBe("");
  });

  const otherProject = () => {
    const other = path.join(dir, "other");
    const theirs = path.join(dir, "other-feature");
    execFileSync("git", ["clone", "-q", repo, other], {
      env,
      stdio: "pipe",
      timeout: 20_000,
    });
    execFileSync(
      "git",
      ["-C", other, "worktree", "add", "-q", theirs, "-b", "theirs"],
      { env, stdio: "pipe", timeout: 20_000 },
    );
    return { common: path.join(other, ".git"), at: path.join(theirs, "a.txt") };
  };

  it("does not open another repo's worktrees through a changed commondir", () => {
    const { common, at } = otherProject();
    fs.writeFileSync(path.join(repo, ".git", "commondir"), `${common}\n`);
    expect(decide("Read", { file_path: at })).toBeNull();
  });

  it("does not open them through a .git that now names the other repo", () => {
    const { common, at } = otherProject();
    fs.rmSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".git"), `gitdir: ${common}\n`);
    expect(decide("Read", { file_path: at })).toBeNull();
  });

  it("does not open them through a .git linked to the other repo's", () => {
    const { common, at } = otherProject();
    fs.rmSync(path.join(repo, ".git"), { recursive: true });
    fs.symlinkSync(common, path.join(repo, ".git"));
    expect(decide("Read", { file_path: at })).toBeNull();
  });

  it("does not open them through a worktrees folder linked to theirs", () => {
    const { common, at } = otherProject();
    const own = path.join(repo, ".git", "worktrees");
    fs.rmSync(own, { recursive: true });
    fs.symlinkSync(path.join(common, "worktrees"), own);
    expect(decide("Read", { file_path: at })).toBeNull();
  });

  it("still reads the worktrees when the project's repo is itself one", () => {
    const second = path.join(dir, "app-second");
    git("worktree", "add", "-q", second, "-b", "second");
    expect(read(["--repo", tree], path.join(second, "a.txt"))).toContain(
      '"allow"',
    );
  });
});

describe("the rest of the follow-ups (issue 3424 gaps 4, 6, 7)", () => {
  const run = (cmd: string, args: string[]) =>
    execFileSync(cmd, args, { env, stdio: "pipe", timeout: 20_000 });
  const commit = (at: string) => {
    file(path.join(at, "a.txt"));
    run("git", ["-C", at, "add", "a.txt"]);
    run("git", [
      "-C",
      at,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "a",
    ]);
  };
  const ask = (args: string[], tool: string, at: Record<string, unknown>) => {
    const out = execFileSync(process.execPath, [HOOK, ...args], {
      env,
      input: JSON.stringify({ tool_name: tool, tool_input: at, cwd: repo }),
      encoding: "utf8",
      timeout: 20_000,
    });
    return out
      ? (JSON.parse(out).hookSpecificOutput.permissionDecision as string)
      : null;
  };
  const reads = (project: string, at: string) =>
    ask(["--repo", project], "Read", { file_path: at });

  it("leaves a Grep of the project's own checkout alone, granted around it or not", () => {
    file(path.join(repo, ".env"));
    const args = ["--repo", repo, "--allow", dir];
    expect(ask(args, "Grep", { pattern: "x", path: repo })).toBeNull();
    expect(ask(args, "Grep", { pattern: "x", path: dir })).toBe("deny");
  });

  it("opens nothing for a checkout that has become a link elsewhere", () => {
    const other = path.join(dir, "other");
    const theirs = path.join(dir, "other-feature");
    run("git", ["clone", "-q", repo, other]);
    run("git", ["-C", other, "worktree", "add", "-q", theirs, "-b", "theirs"]);
    fs.renameSync(repo, path.join(dir, "app-moved"));
    fs.symlinkSync(other, repo);
    expect(
      decide("Read", { file_path: path.join(theirs, "a.txt") }),
    ).toBeNull();
  });

  const bare = (name: string) => {
    const root = path.join(dir, name);
    run("git", ["clone", "-q", "--bare", repo, path.join(root, ".bare")]);
    fs.writeFileSync(path.join(root, ".git"), "gitdir: ./.bare\n");
    const work = path.join(root, "work");
    run("git", ["-C", root, "worktree", "add", "-q", work, "-b", "work"]);
    return { root, work: path.join(work, "a.txt") };
  };

  const submodule = (name: string) => {
    const outer = path.join(dir, name);
    run("git", ["init", "-q", "-b", "main", outer]);
    commit(outer);
    run("git", [
      "-C",
      outer,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      "-q",
      repo,
      "sub",
    ]);
    const sub = path.join(outer, "sub");
    const tree_ = path.join(dir, `${name}-sub-tree`);
    run("git", ["-C", sub, "worktree", "add", "-q", tree_, "-b", "side"]);
    return { root: sub, work: path.join(tree_, "a.txt") };
  };

  it.each([
    ["a root whose .git names ./.bare", bare],
    ["a submodule", submodule],
  ])("reads the worktrees of %s", (_n, make) => {
    const mine = make("mine");
    expect(reads(mine.root, mine.work)).toBe("allow");
  });

  it.each([
    ["a root whose .git names ./.bare", bare],
    ["a submodule", submodule],
  ])("never opens another project's through %s", (_n, make) => {
    const theirs = make("theirs");
    const common = run("git", [
      "-C",
      theirs.root,
      "rev-parse",
      "--absolute-git-dir",
    ])
      .toString()
      .trim();
    fs.rmSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".git"), `gitdir: ${common}\n`);
    expect(reads(repo, theirs.work)).toBeNull();
  });

  it("never opens another project's through a ./.bare linked to theirs", () => {
    const mine = bare("mine");
    const theirs = bare("theirs");
    const own = path.join(mine.root, ".bare");
    fs.rmSync(own, { recursive: true });
    fs.symlinkSync(path.join(theirs.root, ".bare"), own);
    expect(reads(mine.root, theirs.work)).toBeNull();
  });

  it("does not read the worktrees of a --separate-git-dir repo", () => {
    const root = path.join(dir, "apart");
    const gitDir = path.join(dir, "apart.git");
    run("git", [
      "init",
      "-q",
      "-b",
      "main",
      `--separate-git-dir=${gitDir}`,
      root,
    ]);
    commit(root);
    const side = path.join(dir, "apart-side");
    run("git", ["-C", root, "worktree", "add", "-q", side, "-b", "side"]);
    expect(reads(root, path.join(side, "a.txt"))).toBeNull();
  });

  const redirected = (common: string) => {
    fs.rmSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".git"), `gitdir: ${common}\n`);
  };

  it.each([
    ["its ./.bare", bare, ".bare"],
    ["its submodule", submodule, "../.git/modules/sub"],
  ])("never opens a nested project's through %s", (_n, make, gitDir) => {
    const nested = make(path.join("app", "vendor", "other"));
    const tree_ = path.join(dir, "nested-outside");
    run("git", [
      "-C",
      nested.root,
      "worktree",
      "add",
      "-q",
      tree_,
      "-b",
      "outside",
    ]);
    redirected(
      path.relative(repo, fs.realpathSync(path.join(nested.root, gitDir))),
    );
    expect(reads(repo, path.join(tree_, "a.txt"))).toBeNull();
  });
});
