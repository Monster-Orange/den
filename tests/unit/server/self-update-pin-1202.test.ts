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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-1202-")));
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

function someoneElsePushes(file = "notes.md", text = "someone else\n"): string {
  const other = path.join(tmp, "other");
  if (!fs.existsSync(other)) git(tmp, "clone", "-q", remote, other);
  fs.writeFileSync(path.join(other, file), text);
  git(other, "add", file);
  git(other, "commit", "-q", "-m", "someone else's change");
  git(other, "push", "-q", "origin", "main");
  return git(remote, "rev-parse", "main");
}

function newPin(): void {
  fs.writeFileSync(path.join(root, "package.json"), pkgJson("1.1.0"));
  fs.writeFileSync(path.join(root, "package-lock.json"), '{"lock":"1.1.0"}\n');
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

describe("issue 1202: a checkout behind its remote catches up to the pushed pin", () => {
  it("behind, nothing else changed: the branch fast-forwards to the pin, the tree is clean, and a pull has nothing to do", async () => {
    someoneElsePushes();
    newPin();

    const step = await commitPin("1.1.0", deps());

    expect(step).toMatchObject({ did: "pushed" });
    const pushed = git(remote, "rev-parse", "main");
    expect(git(root, "rev-parse", "HEAD")).toBe(pushed);
    expect(git(root, "status", "--porcelain")).toBe("");
    expect(fs.readFileSync(path.join(root, "notes.md"), "utf8")).toBe(
      "someone else\n",
    );
    expect(() => git(root, "pull", "-q", "--ff-only")).not.toThrow();
    expect(git(root, "rev-parse", "HEAD")).toBe(pushed);
  });

  it("behind, a staged file of the person's own: kept staged, the branch still catches up", async () => {
    someoneElsePushes();
    fs.writeFileSync(path.join(root, "draft.md"), "staged draft\n");
    git(root, "add", "draft.md");
    newPin();

    const step = await commitPin("1.1.0", deps());

    expect(step).toMatchObject({ did: "pushed" });
    expect(git(root, "rev-parse", "HEAD")).toBe(
      git(remote, "rev-parse", "main"),
    );
    expect(git(root, "status", "--porcelain")).toBe("A  draft.md");
  });

  it("behind, a local change git won't overwrite: the checkout is left as it was, and doctor says to pull", async () => {
    fs.writeFileSync(path.join(root, "notes.md"), "base\n");
    git(root, "add", "notes.md");
    git(root, "commit", "-q", "-m", "notes");
    git(root, "push", "-q", "origin", "main");
    someoneElsePushes("notes.md", "theirs\n");
    fs.writeFileSync(path.join(root, "notes.md"), "mine, not saved yet\n");
    const before = git(root, "rev-parse", "HEAD");
    newPin();

    const step = await commitPin("1.1.0", deps());

    expect(step).toMatchObject({ did: "pushed" });
    expect(git(root, "rev-parse", "HEAD")).toBe(before);
    expect(fs.readFileSync(path.join(root, "notes.md"), "utf8")).toBe(
      "mine, not saved yet\n",
    );
    expect(fs.readFileSync(path.join(root, "package.json"), "utf8")).toBe(
      pkgJson("1.1.0"),
    );
    expect(pinDoctorText(readPinRecord(stateDir))).toMatch(
      /^pin 1\.1\.0: pushed \([0-9a-f]{12}\); the checkout is behind and has local changes, so pull to get the pin$/,
    );
    expect(pinBellMessage(step, "Den")).toMatchObject({
      key: "bell.m.pinPushedBehind",
      text: expect.stringMatching(
        /^Den updated to 1\.1\.0: its pin is pushed \([0-9a-f]{12}\), but the checkout is behind and has local changes, so pull to get the pin$/,
      ),
    });
  });

  it("behind, a pin file staged as something other than the pin: the staged copy is kept, and doctor says to pull (Reviewer E)", async () => {
    someoneElsePushes();
    const before = git(root, "rev-parse", "HEAD");
    fs.writeFileSync(path.join(root, "package.json"), pkgJson("1.0.5"));
    git(root, "add", "package.json");
    newPin();

    const step = await commitPin("1.1.0", deps());

    expect(step).toMatchObject({ did: "pushed" });
    expect(git(root, "rev-parse", "HEAD")).toBe(before);
    expect(git(root, "show", ":package.json")).toBe(pkgJson("1.0.5").trim());
    expect(fs.readFileSync(path.join(root, "package.json"), "utf8")).toBe(
      pkgJson("1.1.0"),
    );
    expect(pinDoctorText(readPinRecord(stateDir))).toMatch(
      /the checkout is behind and has local changes, so pull to get the pin$/,
    );
  });

  it("a branch switched to after the push, from the same base: it never moves to the pin (Reviewer E)", async () => {
    someoneElsePushes();
    const before = git(root, "rev-parse", "HEAD");
    newPin();
    const real = pinGit(root, { env });
    const switched: typeof real = async (args, e) => {
      const r = await real(args, e);
      if (args[0] === "push" && r.code === 0)
        git(root, "checkout", "-q", "-b", "side");
      return r;
    };

    const step = await commitPin("1.1.0", deps({ git: switched }));

    expect(step).toMatchObject({ did: "pushed" });
    expect(git(root, "symbolic-ref", "--short", "HEAD")).toBe("side");
    expect(git(root, "rev-parse", "side")).toBe(before);
    expect(git(root, "rev-parse", "main")).toBe(before);
  });

  it("on the tip, as before: the branch takes the pin, and doctor has nothing to add", async () => {
    newPin();

    const step = await commitPin("1.1.0", deps());

    expect(step).toMatchObject({ did: "pushed" });
    expect(git(root, "rev-parse", "HEAD")).toBe(
      git(remote, "rev-parse", "main"),
    );
    expect(git(root, "status", "--porcelain")).toBe("");
    expect(pinDoctorText(readPinRecord(stateDir))).toBeNull();
    expect(pinBellMessage(step, "Den")).toMatchObject({
      key: "bell.m.pinPushed",
    });
  });
});
