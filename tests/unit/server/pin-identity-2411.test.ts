import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { commitPin, pinGit } from "../../../src/updates/pin-commit.js";
import { agentsCommitter } from "../../../src/shared/agents/agents-committer.js";
import {
  AGENT_GIT_EMAIL_DEFAULT,
  AGENT_GIT_NAME_DEFAULT,
  ensureAgentSigningKey,
} from "../../../src/shared/agents/git-signing.js";

let tmp: string;
let root: string;
let remote: string;
let stateDir: string;
let env: NodeJS.ProcessEnv;
let personKey: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd,
    env,
    encoding: "utf8",
  }).replace(/\n+$/, "");

const keygen = (file: string) =>
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", file], {
    timeout: 90_000,
    killSignal: "SIGKILL",
  });

const fingerprint = (key: string) =>
  execFileSync("ssh-keygen", ["-lf", `${key}.pub`], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    encoding: "utf8",
  }).split(" ")[1];

const identity = (rev: string) =>
  git(remote, "log", "-1", "--format=%an|%ae|%cn|%ce", rev);

const both = (name: string, email: string) =>
  [name, email, name, email].join("|");

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2411-")));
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
  personKey = path.join(home, "person_key");
  keygen(personKey);
  git(tmp, "init", "-q", "--bare", "-b", "main", remote);
  git(tmp, "init", "-q", "-b", "main", root);
  for (const [k, v] of [
    ["user.name", "Pat Person"],
    ["user.email", "pat@example.invalid"],
    ["author.name", "Pat Author"],
    ["committer.email", "pat.committer@example.invalid"],
    ["gpg.format", "ssh"],
    ["user.signingkey", personKey],
  ])
    git(root, "config", k, v);
  fs.writeFileSync(path.join(root, "package.json"), '{"v":"1.0.0"}\n');
  fs.writeFileSync(path.join(root, "package-lock.json"), '{"v":"1.0.0"}\n');
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "the distribution");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "-u", "origin", "main");
  git(root, "config", "commit.gpgsign", "true");
  fs.writeFileSync(path.join(root, "package.json"), '{"v":"1.1.0"}\n');
  fs.writeFileSync(path.join(root, "package-lock.json"), '{"v":"1.1.0"}\n');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PERSON = [
  "Pat Author",
  "pat@example.invalid",
  "Pat Person",
  "pat.committer@example.invalid",
].join("|");
const PLACEHOLDER = both(AGENT_GIT_NAME_DEFAULT, AGENT_GIT_EMAIL_DEFAULT);

describe("Den's pin commit keeps git's own name and email, signed with the agents' key (issues 2411, 2856)", () => {
  it("no agents.git name or email: git's own, and the agents' key signs", async () => {
    const made = ensureAgentSigningKey(stateDir);
    const who = agentsCommitter(() => undefined, stateDir);
    const step = await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, { env, who }),
      signed: !!who.signingKey,
    });
    expect(step).toMatchObject({ did: "pushed" });
    expect(identity("main")).toBe(PERSON);
    const signedBy = git(
      remote,
      "-c",
      `gpg.ssh.allowedSignersFile=${made.allowedSigners}`,
      "log",
      "-1",
      "--format=%G?|%GF",
      "main",
    );
    expect(signedBy).toBe(`G|${fingerprint(made.signingKey)}`);
  });

  it("agents.git.name and email when they are set", async () => {
    const who = agentsCommitter(
      () => ({ name: "Crew Bot", email: "crew@example.invalid" }),
      stateDir,
    );
    await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, { env, who }),
    });
    expect(identity("main")).toBe(both("Crew Bot", "crew@example.invalid"));
  });

  it("only the email set: that email, and git's own name", async () => {
    const who = agentsCommitter(
      () => ({ email: "crew@example.invalid" }),
      stateDir,
    );
    await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, { env, who }),
    });
    expect(identity("main")).toBe(
      [
        "Pat Author",
        "crew@example.invalid",
        "Pat Person",
        "crew@example.invalid",
      ].join("|"),
    );
  });

  it("no agents' key: unsigned, and still git's own identity", async () => {
    const who = agentsCommitter(() => ({ off: true }), stateDir);
    expect(who.signingKey).toBeUndefined();
    await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, { env, who }),
    });
    expect(identity("main")).toBe(PERSON);
    expect(git(remote, "cat-file", "commit", "main")).not.toMatch(/gpgsig/);
  });

  it("a caller that names nobody gets git's own too", async () => {
    await commitPin("1.1.0", { root, stateDir, git: pinGit(root, { env }) });
    expect(identity("main")).toBe(PERSON);
  });

  it("git has no name or email at all: the placeholder, only then", async () => {
    for (const k of [
      "user.name",
      "user.email",
      "author.name",
      "committer.email",
    ])
      git(root, "config", "--unset", k);
    await commitPin("1.1.0", { root, stateDir, git: pinGit(root, { env }) });
    expect(identity("main")).toBe(PLACEHOLDER);
  });

  it("only agents.github set (a machine account): its name and email", async () => {
    const file = path.join(tmp, "user.yml");
    fs.writeFileSync(
      file,
      "agents:\n  github:\n    name: Machine Account\n    email: machine@example.invalid\n",
    );
    const who = agentsCommitter(() => undefined, stateDir, file);
    expect(who).toMatchObject({
      name: "Machine Account",
      email: "machine@example.invalid",
    });
    await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, { env, who }),
    });
    expect(identity("main")).toBe(
      both("Machine Account", "machine@example.invalid"),
    );
  });

  it("with the agents' key, an identity that is only in GIT_CONFIG_* is kept", async () => {
    for (const k of [
      "user.name",
      "user.email",
      "author.name",
      "committer.email",
    ])
      git(root, "config", "--unset", k);
    const made = ensureAgentSigningKey(stateDir);
    const who = { signingKey: made.signingKey };
    const viaConfig = {
      ...env,
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "user.name",
      GIT_CONFIG_VALUE_0: "Env Person",
      GIT_CONFIG_KEY_1: "user.email",
      GIT_CONFIG_VALUE_1: "env@example.invalid",
    };
    await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, { env: viaConfig, who }),
      signed: true,
    });
    expect(identity("main")).toBe(both("Env Person", "env@example.invalid"));
    expect(git(remote, "cat-file", "commit", "main")).toMatch(/gpgsig/);
  });

  it("a caller's GIT_CONFIG_* naming the person's key never beats the agents' key", async () => {
    const made = ensureAgentSigningKey(stateDir);
    const who = { signingKey: made.signingKey };
    const viaConfig = {
      ...env,
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_0: "user.signingkey",
      GIT_CONFIG_VALUE_0: personKey,
      GIT_CONFIG_KEY_1: "commit.gpgsign",
      GIT_CONFIG_VALUE_1: "true",
    };
    await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, { env: viaConfig, who }),
      signed: true,
    });
    const signedBy = git(
      remote,
      "-c",
      `gpg.ssh.allowedSignersFile=${made.allowedSigners}`,
      "log",
      "-1",
      "--format=%G?|%GF",
      "main",
    );
    expect(signedBy).toBe(`G|${fingerprint(made.signingKey)}`);
  });
});
