import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  AGENT_KEY_REFUSED,
  agentCommitDeps,
  agentCommitEnv,
} from "../../../src/shared/agents/agent-commit-env";
import {
  AGENT_GIT_EMAIL_DEFAULT,
  AGENT_GIT_NAME_DEFAULT,
} from "../../../src/shared/agents/git-signing";

describe("an agent's commits carry the agents' identity and key (issue 2541)", () => {
  let dir: string;
  let repo: string;
  let agentsKey: string;
  let personKey: string;

  const keygen = (name: string) => {
    const key = path.join(dir, name);
    spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
    return key;
  };
  const git = (env: Record<string, string>, ...args: string[]) =>
    spawnSync("git", args, {
      cwd: repo,
      encoding: "utf8",
      timeout: 30_000,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: dir,
        GIT_CONFIG_NOSYSTEM: "1",
        ...env,
      },
    });
  const commit = (env: Record<string, string>, ...args: string[]) =>
    git(env, "commit", "-q", "--allow-empty", "-m", "c", ...args);
  const head = () =>
    git({}, "log", "-1", "--format=%an|%ae|%cn|%ce").stdout.trim();
  const commits = () => git({}, "rev-list", "--all", "--count").stdout.trim();
  const AGENT = `${AGENT_GIT_NAME_DEFAULT}|${AGENT_GIT_EMAIL_DEFAULT}|${AGENT_GIT_NAME_DEFAULT}|${AGENT_GIT_EMAIL_DEFAULT}`;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2541-"));
    repo = path.join(dir, "repo");
    spawnSync("git", ["init", "-q", repo]);
    agentsKey = keygen("agents");
    personKey = keygen("person");
    for (const [k, v] of [
      ["user.name", "person"],
      ["user.email", "person@example.invalid"],
      ["author.name", "person"],
      ["gpg.format", "ssh"],
      ["user.signingkey", personKey],
      ["commit.gpgsign", "true"],
    ])
      git({}, "config", k, v);
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("rewrites the person's repo identity and signs with the agents' key", () => {
    const env = agentCommitEnv({
      signing: { signingKey: agentsKey },
      pairs: [],
      guardDir: dir,
    });
    expect(commit(env).status).toBe(0);
    expect(head()).toBe(AGENT);
  });

  it("uses the name and email from the setting when set", () => {
    const env = agentCommitEnv({
      signing: { signingKey: agentsKey },
      pairs: [],
      guardDir: dir,
      name: "machine",
      email: "machine@example.invalid",
    });
    expect(commit(env).status).toBe(0);
    expect(head()).toBe(
      "machine|machine@example.invalid|machine|machine@example.invalid",
    );
  });

  it("refuses another key before the commit is made", () => {
    const env = agentCommitEnv({
      signing: { signingKey: agentsKey },
      pairs: [],
      guardDir: dir,
    });
    const r = commit(env, `-S${personKey}`);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(AGENT_KEY_REFUSED);
    expect(commits()).toBe("0");
  });

  it("refuses a repo's own signing key when Den gave the agent none", () => {
    const env = agentCommitEnv({
      signing: undefined,
      pairs: [],
      guardDir: dir,
    });
    const r = commit(env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(AGENT_KEY_REFUSED);
    expect(commits()).toBe("0");
  });

  const offEnv = () =>
    agentCommitEnv({
      signing: undefined,
      off: true,
      pairs: [["den.probe", "1"]],
      guardDir: dir,
    });

  it("makes an unsigned commit and tag in a repo that signs, when signing is off", () => {
    const env = offEnv();
    expect(git(env, "config", "--get", "den.probe").stdout.trim()).toBe("1");
    git({}, "config", "tag.gpgsign", "true");
    expect(commit(env).status).toBe(0);
    expect(head()).toBe(AGENT);
    expect(git({}, "log", "-1", "--format=%G?").stdout.trim()).toBe("N");
    expect(git(env, "tag", "-m", "t", "t1").status).toBe(0);
    expect(git({}, "cat-file", "tag", "t1").stdout).not.toContain("-----BEGIN");
  });

  it("refuses an asked-for signature when signing is off", () => {
    const r = commit(offEnv(), "-S");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(AGENT_KEY_REFUSED);
    expect(commits()).toBe("0");
  });

  it("refuses an X.509 signature before the commit is made", () => {
    git({}, "config", "gpg.format", "x509");
    const env = agentCommitEnv({
      signing: undefined,
      pairs: [],
      guardDir: dir,
    });
    const r = commit(env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(AGENT_KEY_REFUSED);
    expect(commits()).toBe("0");
  });

  it("takes the name, email and key from agents.github when set, else agents.git", () => {
    const userFile = path.join(dir, "user.yml");
    const deps = agentCommitDeps({
      agentsConfig: () => ({ git: { name: "older", signingKey: personKey } }),
      userConfigFile: () => userFile,
      stateDir: () => dir,
      env: {},
    });
    fs.writeFileSync(userFile, "{}\n");
    expect(deps.agentSigning(repo)?.signingKey).toBe(personKey);
    expect(deps.agentCommitEnv(undefined, []).GIT_AUTHOR_NAME).toBe("older");

    fs.writeFileSync(
      userFile,
      [
        "agents:",
        "  github:",
        "    name: machine",
        "    email: machine@example.invalid",
        `    signing_key: ${agentsKey}`,
        "",
      ].join("\n"),
    );
    const signing = deps.agentSigning(repo);
    expect(signing?.signingKey).toBe(agentsKey);
    expect(commit(deps.agentCommitEnv(signing, [])).status).toBe(0);
    expect(head()).toBe(
      "machine|machine@example.invalid|machine|machine@example.invalid",
    );
  });
});
