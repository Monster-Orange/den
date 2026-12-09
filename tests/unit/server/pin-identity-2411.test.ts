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
  execFileSync("git", args, { cwd, env, encoding: "utf8" }).replace(/\n+$/, "");

const keygen = (file: string) =>
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", file]);

const fingerprint = (key: string) =>
  execFileSync("ssh-keygen", ["-lf", `${key}.pub`], {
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

describe("Den's pin commit is the agents', never the person's (issue 2411)", () => {
  it("agents' author and committer, signed with the agents' key", async () => {
    const made = ensureAgentSigningKey(stateDir);
    const who = agentsCommitter(() => undefined, stateDir);
    const step = await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, { env, who }),
      signed: !!who.signingKey,
    });
    expect(step).toMatchObject({ did: "pushed" });
    expect(identity("main")).toBe(
      both(AGENT_GIT_NAME_DEFAULT, AGENT_GIT_EMAIL_DEFAULT),
    );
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
    await commitPin("1.1.0", { root, stateDir, git: pinGit(root, { env, who }) });
    expect(identity("main")).toBe(both("Crew Bot", "crew@example.invalid"));
  });

  it("no agents' key: unsigned, and still the agents' identity", async () => {
    const who = agentsCommitter(() => ({ off: true }), stateDir);
    expect(who.signingKey).toBeUndefined();
    await commitPin("1.1.0", { root, stateDir, git: pinGit(root, { env, who }) });
    expect(identity("main")).toBe(
      both(AGENT_GIT_NAME_DEFAULT, AGENT_GIT_EMAIL_DEFAULT),
    );
    expect(git(remote, "cat-file", "commit", "main")).not.toMatch(/gpgsig/);
  });

  it("a caller that names nobody gets the agents too, even over GIT_AUTHOR_*", async () => {
    await commitPin("1.1.0", {
      root,
      stateDir,
      git: pinGit(root, {
        env: {
          ...env,
          GIT_AUTHOR_NAME: "Pat Env",
          GIT_COMMITTER_EMAIL: "pat.env@example.invalid",
        },
      }),
    });
    expect(identity("main")).toBe(
      both(AGENT_GIT_NAME_DEFAULT, AGENT_GIT_EMAIL_DEFAULT),
    );
  });
});
