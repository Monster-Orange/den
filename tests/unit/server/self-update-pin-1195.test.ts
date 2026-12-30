import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  commitPin,
  pinBellMessage,
  pinGit,
  readPinRecord,
  type GitRun,
} from "../../../src/updates/pin-commit.js";
import { pinDoctorText } from "../../../src/updates/pin-record.js";

let tmp: string;
let remote: string;
let root: string;
let stateDir: string;
let env: NodeJS.ProcessEnv;

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args],
    { timeout: 90_000, killSignal: "SIGKILL", cwd, env, encoding: "utf8" },
  ).replace(/\n+$/, "");

const pkgJson = (v: string) =>
  JSON.stringify({ name: "dist", dependencies: { "@example/den": v } }) + "\n";

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-1195-")));
  const home = path.join(tmp, "home");
  fs.mkdirSync(home);
  env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"),
  };
  remote = path.join(tmp, "remote.git");
  root = path.join(tmp, "dist");
  stateDir = path.join(tmp, "state");
  git(tmp, "init", "-q", "--bare", "-b", "main", remote);
  git(tmp, "init", "-q", "-b", "main", root);
  fs.writeFileSync(path.join(root, "package.json"), pkgJson("1.0.0"));
  fs.writeFileSync(path.join(root, "package-lock.json"), '{"lock":"1.0.0"}\n');
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "the distribution");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function unpushedWork(): string {
  fs.writeFileSync(path.join(root, "work.md"), "not published yet\n");
  git(root, "add", "work.md");
  git(root, "commit", "-q", "-m", "local work, not pushed");
  return git(root, "rev-parse", "HEAD");
}

function newPin(): void {
  fs.writeFileSync(path.join(root, "package.json"), pkgJson("1.1.0"));
  fs.writeFileSync(path.join(root, "package-lock.json"), '{"lock":"1.1.0"}\n');
}

function fakeGh(): string[] {
  const script = path.join(tmp, "gh.mjs");
  fs.writeFileSync(
    script,
    `import * as fs from "fs";
fs.appendFileSync(${JSON.stringify(path.join(tmp, "gh.log"))}, JSON.stringify(process.argv.slice(2)) + "\\n");
process.stdout.write("https://example.invalid/acme/dist/pull/9\\n");
`,
  );
  return [process.execPath, script];
}

const deps = (extra: Record<string, unknown> = {}) => ({
  root,
  stateDir,
  git: pinGit(root, { env }),
  run: (argv: string[], cwd: string) =>
    new Promise<{ code: number | null; out: string }>((resolve) => {
      try {
        resolve({
          code: 0,
          out: execFileSync(argv[0], argv.slice(1), {
            timeout: 90_000,
            killSignal: "SIGKILL",
            cwd,
            env,
            encoding: "utf8",
          }),
        });
      } catch (e) {
        resolve({ code: 1, out: String(e) });
      }
    }),
  ...extra,
});

const shape = (cwd: string, rev: string) => ({
  parents: git(cwd, "rev-list", "--parents", "-n", "1", rev)
    .split(" ")
    .slice(1),
  files: git(cwd, "show", "--name-only", "--format=", rev)
    .split("\n")
    .filter(Boolean)
    .sort(),
});

describe("issue 1195: the pin commit is built on the remote's tip, never local HEAD", () => {
  it("push mode, a checkout ahead of the remote: the pin goes to a pull request, built on the remote tip, and says why", async () => {
    const tip = git(remote, "rev-parse", "main");
    const local = unpushedWork();
    newPin();

    const step = await commitPin("1.1.0", deps({ gh: fakeGh() }));

    expect(step).toMatchObject({
      did: "pr",
      branch: "den/pin-1.1.0",
      via: "ahead",
    });
    expect(git(remote, "rev-parse", "main")).toBe(tip);
    expect(shape(remote, "den/pin-1.1.0")).toEqual({
      parents: [tip],
      files: ["package-lock.json", "package.json"],
    });
    expect(() => git(remote, "cat-file", "-e", local)).toThrow();
    expect(git(root, "rev-parse", "HEAD")).toBe(local);
    expect(pinBellMessage(step, "Den")).toMatchObject({
      key: "bell.m.pinPrAhead",
      vars: { n: "9", branch: "den/pin-1.1.0" },
    });
    expect(pinDoctorText(readPinRecord(stateDir))).toBe(
      "pin 1.1.0: the checkout has commits not pushed, so the pin went to a pull request; opened #9 (https://example.invalid/acme/dist/pull/9)",
    );
  });

  it("another fetch rewriting FETCH_HEAD meanwhile never moves the pin onto another branch", async () => {
    const other = path.join(tmp, "other");
    git(tmp, "clone", "-q", remote, other);
    git(other, "checkout", "-q", "-b", "feature");
    fs.writeFileSync(path.join(other, "feature.md"), "unreviewed\n");
    git(other, "add", "feature.md");
    git(other, "commit", "-q", "-m", "unreviewed feature");
    git(other, "push", "-q", "origin", "feature");
    const feature = git(remote, "rev-parse", "feature");
    git(root, "fetch", "-q", "origin", "feature");
    const tip = git(remote, "rev-parse", "main");
    newPin();
    const real = pinGit(root, { env });
    const racing: GitRun = async (args, extra) => {
      const r = await real(args, extra);
      if (args[0] === "fetch")
        fs.writeFileSync(
          path.join(root, ".git", "FETCH_HEAD"),
          `${feature}\t\tbranch 'feature' of ${remote}\n`,
        );
      return r;
    };

    const step = await commitPin("1.1.0", deps({ git: racing }));

    expect(step).toMatchObject({ did: "pushed" });
    expect(shape(remote, "main")).toEqual({
      parents: [tip],
      files: ["package-lock.json", "package.json"],
    });
    expect(() => git(remote, "show", "main:feature.md")).toThrow();
  });

  it("a pin built on a stale tip is built again once the remote has moved", async () => {
    newPin();
    git(root, "remote", "set-url", "origin", path.join(tmp, "offline.git"));
    const first = await commitPin("1.1.0", deps());
    expect(first).toMatchObject({ did: "push_failed" });
    const other = path.join(tmp, "other");
    git(tmp, "clone", "-q", remote, other);
    fs.writeFileSync(path.join(other, "notes.md"), "someone else\n");
    git(other, "add", "notes.md");
    git(other, "commit", "-q", "-m", "someone else's change");
    git(other, "push", "-q", "origin", "main");
    const tip = git(remote, "rev-parse", "main");

    git(root, "remote", "set-url", "origin", remote);
    const again = await commitPin("1.1.0", deps());

    expect(again).toMatchObject({ did: "pushed" });
    expect(shape(remote, "main")).toEqual({
      parents: [tip],
      files: ["package-lock.json", "package.json"],
    });
    expect(git(remote, "show", "main:notes.md")).toBe("someone else");
    expect(() =>
      git(
        root,
        "merge-base",
        "--is-ancestor",
        "HEAD",
        "refs/remotes/origin/main",
      ),
    ).not.toThrow();
  });

  it("pr mode, a commit not pushed yet: den/pin-<version> and the pull request hold only the pin", async () => {
    const tip = git(remote, "rev-parse", "main");
    const local = unpushedWork();
    newPin();

    const step = await commitPin("1.1.0", deps({ mode: "pr", gh: fakeGh() }));

    expect(step).toMatchObject({ did: "pr", branch: "den/pin-1.1.0" });
    expect(shape(remote, "den/pin-1.1.0")).toEqual({
      parents: [tip],
      files: ["package-lock.json", "package.json"],
    });
    expect(() => git(remote, "cat-file", "-e", local)).toThrow();
    expect(git(root, "rev-parse", "HEAD")).toBe(local);
  });

  it("the remote moved on: the pin is built on its new tip, fetched, and the push goes through", async () => {
    const other = path.join(tmp, "other");
    git(tmp, "clone", "-q", remote, other);
    fs.writeFileSync(path.join(other, "notes.md"), "someone else\n");
    git(other, "add", "notes.md");
    git(other, "commit", "-q", "-m", "someone else's change");
    git(other, "push", "-q", "origin", "main");
    const tip = git(remote, "rev-parse", "main");
    const before = git(root, "rev-parse", "HEAD");
    newPin();

    const step = await commitPin("1.1.0", deps());

    expect(step).toMatchObject({ did: "pushed" });
    const pushed = git(remote, "rev-parse", "main");
    expect(shape(remote, pushed)).toEqual({
      parents: [tip],
      files: ["package-lock.json", "package.json"],
    });
    expect(git(remote, "show", "main:notes.md")).toBe("someone else");
    expect(git(root, "merge-base", "--is-ancestor", before, "HEAD")).toBe("");
    expect(git(root, "rev-parse", "HEAD")).toBe(pushed);
  });

  it("nothing unpushed: as before, the checkout's branch is the pushed pin commit", async () => {
    fs.writeFileSync(path.join(root, "draft.md"), "staged draft\n");
    git(root, "add", "draft.md");
    newPin();

    const step = await commitPin("1.1.0", deps());

    expect(step).toMatchObject({ did: "pushed" });
    expect(git(root, "rev-parse", "HEAD")).toBe(
      git(remote, "rev-parse", "main"),
    );
    expect(git(root, "status", "--porcelain")).toBe("A  draft.md");
    expect(shape(remote, "main").files).toEqual([
      "package-lock.json",
      "package.json",
    ]);
  });

  it("the remote can't be reached and its tip was never fetched: nothing is committed, tried again next check", async () => {
    unpushedWork();
    newPin();
    git(root, "remote", "set-url", "origin", path.join(tmp, "offline.git"));
    git(root, "update-ref", "-d", "refs/remotes/origin/main");

    const step = await commitPin("1.1.0", deps());

    expect(step).toMatchObject({ did: "commit_failed", first: true });
    expect(readPinRecord(stateDir)).toMatchObject({ state: "commit_failed" });
    expect(git(root, "log", "-1", "--format=%s")).toBe(
      "local work, not pushed",
    );
  });
});
