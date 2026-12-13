import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig } from "../agents/helpers/rig.js";
import {
  githubTokenView,
  removeGithubToken,
  saveGithubToken,
  type GithubTokenFileDeps,
} from "../../../src/secrets/github-token-file.js";
import {
  agentGithubEnv,
  githubGitPairs,
  readAgentGithub,
} from "../../../src/secrets/agent-github.js";
import { agentGitEnv } from "../../../src/shared/agents/git-signing.js";
import type { UserConfig } from "../../../src/shared/den-config.js";

const TOKEN = "fake-gh-token-2568-aaaaaaaaaaaaaaaa";
const tmps: string[] = [];

afterEach(async () => {
  await cleanupRigs();
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function files(initial: UserConfig = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-2568-"));
  tmps.push(dir);
  let user = initial;
  const deps: GithubTokenFileDeps = {
    stateDir: path.join(dir, "state"),
    readUser: () => structuredClone(user),
    writeUser: (u) => {
      user = u;
    },
  };
  const source = () => readAgentGithub(user).token;
  return { dir, deps, source, user: () => user };
}

describe("issue 2568: saving the agents' GitHub token", () => {
  it("writes a 0600 file and stores only the source under agents.github.token", () => {
    const f = files({ agents: { github: { name: "kept" } } } as UserConfig);
    saveGithubToken(TOKEN, f.deps);
    const src = f.source()!;
    expect(src.startsWith("file:")).toBe(true);
    const file = src.slice("file:".length);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(file, "utf-8").trim()).toBe(TOKEN);
    expect(JSON.stringify(f.user())).not.toContain(TOKEN);
    expect(
      (f.user() as { agents: { github: { name: string } } }).agents.github.name,
    ).toBe("kept");
    expect(githubTokenView(src, f.deps.stateDir)).toEqual({
      set: true,
      saved: true,
    });
  });

  it("remove deletes the file and the source; replace overwrites", () => {
    const f = files();
    saveGithubToken(TOKEN, f.deps);
    saveGithubToken("fake-second-token", f.deps);
    const file = f.source()!.slice("file:".length);
    expect(fs.readFileSync(file, "utf-8").trim()).toBe("fake-second-token");
    expect(removeGithubToken(f.deps)).toBe(true);
    expect(f.source()).toBeUndefined();
    expect(fs.existsSync(file)).toBe(false);
    expect(githubTokenView(f.source(), f.deps.stateDir)).toEqual({
      set: false,
      saved: false,
    });
  });
});

describe("issue 2568: the agent's environment", () => {
  it("a file: source gives GH_TOKEN and the git pairs", async () => {
    const f = files();
    saveGithubToken(TOKEN, f.deps);
    const r = await agentGithubEnv(f.source(), {});
    expect(r.env).toEqual({ GH_TOKEN: TOKEN });
    expect(r.pairs).toEqual(githubGitPairs());
    expect(r.problem).toBeUndefined();
  });

  it("an env: source is read under its own name", async () => {
    const r = await agentGithubEnv("env:MY_GH", { MY_GH: TOKEN });
    expect(r.env).toEqual({ GH_TOKEN: TOKEN });
  });

  it("no source: nothing is added, and the caller's GH_TOKEN is not used", async () => {
    const r = await agentGithubEnv(undefined, { GH_TOKEN: "the-persons" });
    expect(r).toEqual({ env: {}, pairs: [] });
  });

  it("an unreadable source still returns, with a problem code and no token", async () => {
    const r = await agentGithubEnv("file:/nonexistent/gh-2568", {});
    expect(r.env).toEqual({});
    expect(r.pairs).toEqual([]);
    expect(r.problem).toBe("unreadable");
  });
});

function gitIn(home: string, env: Record<string, string>, args: string[], input = "") {
  return spawnSync("git", args, {
    input,
    encoding: "utf-8",
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: home,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"),
      GIT_TERMINAL_PROMPT: "0",
      ...env,
    },
  });
}

describe("issue 2568: git as the agent runs it", () => {
  function setup() {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-git-2568-"));
    tmps.push(home);
    const asked = path.join(home, "person-helper-asked");
    const helper = path.join(home, "person-helper.sh");
    fs.writeFileSync(
      helper,
      `#!/bin/sh\necho "$1" >> "${asked}"\nif [ "$1" = get ]; then echo username=person; echo password=persons-own; fi\n`,
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(home, ".gitconfig"),
      `[credential]\n\thelper = ${helper}\n`,
    );
    const env: Record<string, string> = {
      ...agentGitEnv({ signingKey: "/k/agent-key" }, githubGitPairs()),
      GH_TOKEN: TOKEN,
    };
    return { home, env, asked };
  }

  it("signing is kept, and the new pairs come after it", () => {
    const { env } = setup();
    const n = Number(env.GIT_CONFIG_COUNT);
    expect(n).toBe(3 + githubGitPairs().length);
    expect(env.GIT_CONFIG_KEY_0).toBe("gpg.format");
    expect(env.GIT_CONFIG_KEY_1).toBe("user.signingkey");
    expect(env.GIT_CONFIG_KEY_2).toBe("commit.gpgsign");
  });

  it("both signing and the identity reach git", () => {
    const { home, env } = setup();
    const get = (k: string) =>
      gitIn(home, env, ["config", "--get", k]).stdout.trim();
    expect(get("commit.gpgsign")).toBe("true");
    expect(get("user.signingkey")).toBe("/k/agent-key");
    expect(get("gpg.format")).toBe("ssh");
  });

  it("an SSH remote of either form is read as https", () => {
    const { home, env } = setup();
    for (const remote of [
      "git@github.com:o/r.git",
      "ssh://git@github.com/o/r.git",
    ])
      expect(
        gitIn(home, env, ["ls-remote", "--get-url", remote]).stdout.trim(),
      ).toBe("https://github.com/o/r.git");
  });

  it("the helper gives github.com the token, and the person's helper is never asked", () => {
    const { home, env, asked } = setup();
    const r = gitIn(
      home,
      env,
      ["credential", "fill"],
      "protocol=https\nhost=github.com\n\n",
    );
    expect(r.stdout).toContain(`password=${TOKEN}`);
    expect(fs.existsSync(asked)).toBe(false);
  });

  it("no config value holds the token", () => {
    const { env } = setup();
    for (const [k, v] of Object.entries(env))
      if (k.startsWith("GIT_CONFIG_")) expect(v).not.toContain(TOKEN);
  });

  it("no pairs with no identity: the signing env is as before", () => {
    expect(agentGitEnv({ signingKey: "/k/x" })).toEqual(
      agentGitEnv({ signingKey: "/k/x" }, []),
    );
    expect(agentGitEnv(undefined, [])).toEqual({});
  });
});

describe("issue 2568: an agent that is started", () => {
  async function started(user: Record<string, unknown>) {
    const r = await rig();
    const config = r.deps.userConfigFile!();
    fs.mkdirSync(path.dirname(config), { recursive: true });
    fs.writeFileSync(config, JSON.stringify(user));
    r.deps.env = { ...r.deps.env, GH_TOKEN: "callers-own-gh-token" };
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
    ).toBe(0);
    const p = r.made[0]!;
    return { r, p, env: p.opts.env as Record<string, string> };
  }

  it("has GH_TOKEN from the source, and gh run there sends that token", async () => {
    const f = files();
    saveGithubToken(TOKEN, f.deps);
    const { env, p, r } = await started({
      agents: { github: { token: f.source() } },
    });
    expect(env.GH_TOKEN).toBe(TOKEN);
    expect(JSON.stringify([p.file, p.args])).not.toContain(TOKEN);
    expect([...r.out, ...r.err].join("\n")).not.toContain(TOKEN);
    for (const [k, v] of Object.entries(env))
      if (k.startsWith("GIT_CONFIG_")) expect(v).not.toContain(TOKEN);
    const bin = path.join(f.dir, "bin");
    fs.mkdirSync(bin, { recursive: true });
    const seen = path.join(f.dir, "gh-saw");
    fs.writeFileSync(
      path.join(bin, "gh"),
      `#!/bin/sh\necho "$GH_TOKEN $*" > "${seen}"\n`,
      { mode: 0o755 },
    );
    spawnSync("gh", ["pr", "create", "--fill"], {
      env: { ...env, PATH: `${bin}:/usr/bin:/bin` },
    });
    expect(fs.readFileSync(seen, "utf-8")).toBe(`${TOKEN} pr create --fill\n`);
  });

  it("the agent's shell keeps GH_TOKEN and the git pairs", async () => {
    const f = files();
    saveGithubToken(TOKEN, f.deps);
    const { r } = await started({ agents: { github: { token: f.source() } } });
    const found = (fs.readdirSync(r.stateDir, { recursive: true }) as string[])
      .filter((n) => n.endsWith("env-hold.sh"))
      .map((n) => fs.readFileSync(path.join(r.stateDir, n), "utf-8"));
    expect(found.length).toBeGreaterThan(0);
    for (const s of found) {
      expect(s).toMatch(/^ {4}(\S+\|)?GH_TOKEN(\|\S+)?\) ;;$/m);
      expect(s).not.toContain(TOKEN);
    }
  });

  it("with no setting it starts as today: no token, the caller's GH_TOKEN held", async () => {
    const { env } = await started({});
    expect(env.GH_TOKEN).toBeUndefined();
    const keys = Object.entries(env)
      .filter(([k]) => k.startsWith("GIT_CONFIG_KEY_"))
      .map(([, v]) => v);
    expect(keys.filter((k) => /^(credential|url)\./.test(k!))).toEqual([]);
  });

  it("an unreadable source: it still starts, with no token and no fallback", async () => {
    const { env } = await started({
      agents: { github: { token: "file:/nonexistent/gh-2568" } },
    });
    expect(env.GH_TOKEN).toBeUndefined();
  });
});
