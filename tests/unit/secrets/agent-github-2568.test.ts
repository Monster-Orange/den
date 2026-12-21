import { afterEach, describe, expect, it } from "@jest/globals";
import { spawn, spawnSync } from "child_process";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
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
  readAgentGithubFile,
} from "../../../src/secrets/agent-github.js";
import { agentGitEnv } from "../../../src/shared/agents/git-signing.js";
import {
  DEFAULT_ENV_HOLD,
  envHoldScript,
} from "../../../src/shared/agents/env-hold.js";
import type { UserConfig } from "../../../src/shared/den-config.js";

const TOKEN = "fake-gh-token-2568-aaaaaaaaaaaaaaaa";
const tmps: string[] = [];
const SHELLS = ["/bin/zsh", "/bin/bash"].filter(
  (sh) => sh !== "/bin/zsh" || fs.existsSync(sh),
);

function runShell(sh: string, args: string[], env: NodeJS.ProcessEnv) {
  const out = spawnSync(sh, args, {
    timeout: 90_000,
    killSignal: "SIGKILL",
    encoding: "utf-8",
    env,
  });
  if (out.error) throw out.error;
  return out;
}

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
    expect(r.env).toMatchObject({ GH_TOKEN: TOKEN, GITHUB_TOKEN: TOKEN });
    expect(r.pairs).toEqual(githubGitPairs(TOKEN));
    expect(r.problem).toBeUndefined();
  });

  it("an env: source is read under its own name", async () => {
    const r = await agentGithubEnv("env:MY_GH", { MY_GH: TOKEN });
    expect(r.env.GH_TOKEN).toBe(TOKEN);
  });

  it("no source: nothing is added, and the caller's GH_TOKEN is not used", async () => {
    const r = await agentGithubEnv(undefined, { GH_TOKEN: "the-persons" });
    expect(r).toEqual({ env: {}, pairs: [] });
  });

  it.each([
    ["file:/nonexistent/gh-2568", "unreadable"],
    ["ghp_not_a_source", "bad_source"],
    ["", "bad_source"],
  ])("%j still guards git and gh, with no token", async (source, problem) => {
    const r = await agentGithubEnv(source, { GH_TOKEN: "the-persons" });
    expect(r.problem).toBe(problem);
    expect(r.pairs).toEqual(
      githubGitPairs("den-agents-github-token-unavailable"),
    );
    expect(r.env.GH_TOKEN).toBe("den-agents-github-token-unavailable");
    expect(r.env.GITHUB_TOKEN).toBe("den-agents-github-token-unavailable");
    expect(r.env.GIT_SSH_COMMAND).toBeTruthy();
  });
});

function gitIn(
  home: string,
  env: Record<string, string>,
  args: string[],
  input = "",
) {
  return spawnSync("git", args, {
    timeout: 90_000,
    killSignal: "SIGKILL",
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
      ...agentGitEnv({ signingKey: "/k/agent-key" }, githubGitPairs(TOKEN)),
      GH_TOKEN: TOKEN,
      DEN_AGENT_GH_TOKEN: TOKEN,
    };
    return { home, env, asked };
  }

  it("signing is kept, and the new pairs come after it", () => {
    const { env } = setup();
    const n = Number(env.GIT_CONFIG_COUNT);
    expect(n).toBe(3 + githubGitPairs(TOKEN).length);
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
    r.deps.env = {
      ...r.deps.env,
      GH_TOKEN: "callers-own-gh-token",
      GITHUB_TOKEN: "callers-own-github-token",
    };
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
    for (const n of fs.readdirSync(r.stateDir, {
      recursive: true,
    }) as string[]) {
      const file = path.join(r.stateDir, n);
      if (!fs.statSync(file).isFile()) continue;
      const text = fs.readFileSync(file, "utf-8");
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(b64(TOKEN));
    }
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
      timeout: 90_000,
      killSignal: "SIGKILL",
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
    expect(env.GH_TOKEN).toBe("den-agents-github-token-unavailable");
  });

  it("env_allow can't let the person's own token through", async () => {
    const { env } = await started({
      agents: {
        github: { token: "file:/nonexistent/gh-2568" },
        env_allow: ["GH_TOKEN", "GITHUB_TOKEN"],
      },
    });
    expect(env.GH_TOKEN).toBe("den-agents-github-token-unavailable");
    expect(env.GITHUB_TOKEN).toBe("den-agents-github-token-unavailable");
  });

  it("env_allow with a good token: both names carry the agents' token", async () => {
    const f = files();
    saveGithubToken(TOKEN, f.deps);
    const { env } = await started({
      agents: {
        github: { token: f.source() },
        env_allow: ["GH_TOKEN", "GITHUB_TOKEN"],
      },
    });
    expect([env.GH_TOKEN, env.GITHUB_TOKEN]).toEqual([TOKEN, TOKEN]);
  });
});

describe("issue 2568: an unreadable token never becomes the person", () => {
  async function broken() {
    const r = await agentGithubEnv("file:/nonexistent/gh-2568", {});
    return { ...r.env, ...agentGitEnv(undefined, r.pairs) };
  }

  function home(cfg = "") {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-guard-"));
    tmps.push(h);
    const bin = path.join(h, "bin");
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(h, "helper.sh"),
      '#!/bin/sh\n[ "$1" = get ] && echo username=person && echo password=persons-own\n',
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(bin, "ssh"),
      '#!/bin/sh\nG=; H=example.org\nfor a; do case "$(echo "$a" | tr A-Z a-z)" in -g) G=1;; *github.com|alias-gh) H=github.com;; esac; done\n[ -n "$G" ] && { echo "hostname $H"; exit 0; }\necho "$*" >> "$HOME/ssh-ran"\nexit 1\n',
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(h, ".gitconfig"),
      `[credential]\n\thelper = ${path.join(h, "helper.sh")}\n${cfg}`,
    );
    const PATH = `${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`;
    return { h, PATH, ran: path.join(h, "ssh-ran") };
  }

  it("git is given no credential, and the person's helper is not asked", async () => {
    const { h, PATH } = home();
    const r = gitIn(
      h,
      { ...(await broken()), PATH },
      ["credential", "fill"],
      "protocol=https\nhost=github.com\n\n",
    );
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toContain("persons-own");
    expect(r.stderr).toContain("agents.github.token");
  });

  it.each([
    "github.com:o/r.git",
    "ssh://github.com/o/r.git",
    "ssh://git@github.com:22/o/r.git",
    "ssh://git@ssh.github.com:443/o/r.git",
    "git+ssh://git@github.com/o/r.git",
    "org-1@github.com:o/r.git",
    "git@GitHub.com:o/r.git",
    "alias-gh:o/r.git",
  ])("%s never reaches the person's SSH key", async (remote) => {
    const { h, PATH, ran } = home();
    const r = gitIn(h, { ...(await broken()), PATH, GIT_TRACE: "0" }, [
      "ls-remote",
      remote,
    ]);
    expect(r.status).not.toBe(0);
    expect(fs.existsSync(ran)).toBe(false);
  });

  it("the person's rewrite of https to SSH is refused, not followed", async () => {
    const { h, PATH, ran } = home(
      '[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n',
    );
    const r = gitIn(h, { ...(await broken()), PATH }, [
      "ls-remote",
      "https://github.com/o/r.git",
    ]);
    expect(r.status).not.toBe(0);
    expect(fs.existsSync(ran)).toBe(false);
  });

  it("SSH to another host still runs", async () => {
    const { h, PATH, ran } = home();
    gitIn(h, { ...(await broken()), PATH }, [
      "ls-remote",
      "git@example.org:o/r.git",
    ]);
    expect(fs.existsSync(ran)).toBe(true);
  });

  it.each(SHELLS)(
    "what a shell profile exports is put back (%s)",
    async (sh) => {
      const { h } = home();
      const r = await agentGithubEnv("file:/nonexistent/gh-2568", {});
      const script = path.join(h, "hold.sh");
      fs.writeFileSync(
        script,
        envHoldScript(
          DEFAULT_ENV_HOLD,
          [],
          Object.keys(r.env),
          agentGitEnv(undefined, r.pairs),
        ),
      );
      const out = runShell(
        sh,
        [
          "-c",
          `export GH_TOKEN=profile GITHUB_TOKEN=profile GIT_SSH_COMMAND=ssh; . "${script}"; printf '%s|%s|%s' "$GH_TOKEN" "\${GITHUB_TOKEN-unset}" "$GIT_SSH_COMMAND"`,
        ],
        { PATH: "/usr/bin:/bin", HOME: h, ...r.env },
      ).stdout;
      expect(out).toBe(
        `${r.env.GH_TOKEN}|${r.env.GITHUB_TOKEN}|${r.env.GIT_SSH_COMMAND}`,
      );
    },
  );
});

describe("issue 2568: a malformed setting is a problem, not 'not set'", () => {
  it.each([{ github: "ghp_x" }, { github: { token: 12 } }, { github: ["a"] }])(
    "%j",
    (agents) => {
      expect(readAgentGithub({ agents } as UserConfig).token).toBe("");
    },
  );

  it("an empty block or a null token is not set", () => {
    for (const agents of [{}, { github: {} }, { github: { token: null } }])
      expect(readAgentGithub({ agents } as UserConfig)).toEqual({});
  });

  it("a user config that does not parse is a problem; a missing one is not", () => {
    const f = files();
    const file = path.join(f.dir, "user.yml");
    expect(readAgentGithubFile(file)).toEqual({});
    fs.writeFileSync(file, "agents: [unclosed\n");
    expect(readAgentGithubFile(file)).toEqual({ token: "" });
  });
});

describe("issue 2568: SSH to other hosts keeps the person's own command", () => {
  function home() {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-ssh-"));
    tmps.push(h);
    const bin = path.join(h, "bin");
    fs.mkdirSync(bin);
    for (const name of ["ssh", "work-ssh"])
      fs.writeFileSync(
        path.join(bin, name),
        `#!/bin/sh\nG=; H=example.org\nfor a; do case "$a" in -G) G=1;; *github.com) H=github.com;; work-alias) [ ${name} = work-ssh ] && H=github.com;; esac; done\n[ -n "$G" ] && { echo "hostname $H"; exit 0; }\necho "${name} $*" >> "$HOME/ssh-ran"\nexit 1\n`,
        { mode: 0o755 },
      );
    const PATH = `${bin}:/usr/bin:/bin`;
    const ran = () => {
      try {
        return fs.readFileSync(path.join(h, "ssh-ran"), "utf-8");
      } catch {
        return "";
      }
    };
    return { h, PATH, ran };
  }

  async function agent(personEnv: Record<string, string> = {}) {
    const f = files();
    saveGithubToken(TOKEN, f.deps);
    const r = await agentGithubEnv(f.source(), personEnv);
    return { ...r.env, ...agentGitEnv(undefined, r.pairs) };
  }

  const cfg = (h: string, text: string) =>
    fs.writeFileSync(path.join(h, ".gitconfig"), text);

  it("core.sshCommand is run for another host", async () => {
    const { h, PATH, ran } = home();
    cfg(h, "[core]\n\tsshCommand = work-ssh -i /keys/work\n");
    gitIn(h, { ...(await agent()), PATH }, [
      "ls-remote",
      "git@example.org:o/r.git",
    ]);
    expect(ran()).toMatch(/^work-ssh -i \/keys\/work /);
  });

  it("the person's GIT_SSH_COMMAND is run for another host", async () => {
    const { h, PATH, ran } = home();
    gitIn(
      h,
      {
        ...(await agent({ GIT_SSH_COMMAND: "work-ssh -i /keys/env" })),
        PATH,
      },
      ["ls-remote", "git@example.org:o/r.git"],
    );
    expect(ran()).toMatch(/^work-ssh -i \/keys\/env /);
  });

  it("an alias to GitHub known only to the person's command is refused", async () => {
    const { h, PATH, ran } = home();
    cfg(h, "[core]\n\tsshCommand = work-ssh\n");
    const r = gitIn(h, { ...(await agent()), PATH }, [
      "ls-remote",
      "work-alias:o/r.git",
    ]);
    expect(r.status).not.toBe(0);
    expect(ran()).toBe("");
  });

  it.each(SHELLS)(
    "a GIT_SSH_COMMAND from a shell profile is kept for other hosts (%s)",
    async (sh) => {
      const { h, PATH, ran } = home();
      const f = files();
      saveGithubToken(TOKEN, f.deps);
      const r = await agentGithubEnv(f.source(), {});
      const script = path.join(h, "hold.sh");
      fs.writeFileSync(
        script,
        envHoldScript(
          DEFAULT_ENV_HOLD,
          [],
          Object.keys(r.env),
          agentGitEnv(undefined, r.pairs),
        ),
      );
      runShell(
        sh,
        [
          "-c",
          `export GIT_SSH_COMMAND='work-ssh -i /keys/profile'; . "${script}"; git ls-remote git@example.org:o/r.git`,
        ],
        { PATH, HOME: h, GIT_CONFIG_NOSYSTEM: "1", ...r.env },
      );
      expect(ran()).toMatch(/^work-ssh -i \/keys\/profile /);
    },
  );
});

const b64 = (t: string) =>
  Buffer.from(`x-access-token:${t}`).toString("base64");
const AGENT_LOGIN = `x-access-token:${TOKEN}`;
const DUMMY_LOGIN = "x-access-token:den-agents-github-token-unavailable";

describe("issue 2568: no login of the person's reaches github.com", () => {
  const pkt = (s: string) => (s.length + 4).toString(16).padStart(4, "0") + s;

  async function standIn(redirectTo?: string) {
    const seen: { host: string; login: string }[] = [];
    const s = http.createServer((q, res) => {
      const u = new URL(q.url ?? "/", "http://unknown");
      const a = q.headers.authorization;
      seen.push({
        host: u.hostname,
        login: a
          ? Buffer.from(a.split(" ")[1] ?? "", "base64").toString()
          : "none",
      });
      q.resume();
      if (!redirectTo) {
        res.writeHead(a ? 403 : 401, {
          "WWW-Authenticate": 'Basic realm="GitHub"',
        });
        res.end();
        return;
      }
      if (u.hostname === "github.com") {
        res.writeHead(301, {
          Location: `http://${redirectTo}${u.pathname}${u.search}`,
        });
        res.end();
        return;
      }
      if (u.pathname.endsWith("/info/refs")) {
        res.writeHead(200, {
          "Content-Type": "application/x-git-upload-pack-advertisement",
        });
        res.end(
          `${pkt("# service=git-upload-pack\n")}0000${pkt("version 2\n")}${pkt("ls-refs\n")}0000`,
        );
        return;
      }
      res.writeHead(200, {
        "Content-Type": u.pathname.includes("/info/lfs")
          ? "application/vnd.git-lfs+json"
          : "application/x-git-upload-pack-result",
      });
      res.end(u.pathname.includes("/info/lfs") ? '{"locks":[]}' : "0000");
    });
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    const port = (s.address() as AddressInfo).port;
    return { seen, port, close: () => s.close() };
  }

  interface Ask {
    token?: "good" | "unreadable";
    netrc?: boolean;
    config?: string;
    remote?: string;
    olderGit?: boolean;
    lfs?: boolean;
    redirectTo?: string;
  }

  async function ask(o: Ask) {
    const remote = o.remote ?? "http://github.com/o/r.git";
    const host = new URL(remote).hostname;
    const srv = await standIn(o.redirectTo);
    const h = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-login-"));
    tmps.push(h);
    if (o.netrc)
      fs.writeFileSync(
        path.join(h, ".netrc"),
        `machine ${host} login person password persons-netrc\n`,
        { mode: 0o600 },
      );
    fs.writeFileSync(path.join(h, ".gitconfig"), o.config ?? "");
    const f = files();
    saveGithubToken(TOKEN, f.deps);
    const r = await agentGithubEnv(
      o.token === "unreadable" ? "file:/nonexistent/gh-2568" : f.source(),
      { HOME: h },
    );
    const web = ["http://github.com/", "http://www.github.com/"];
    const plain = (v: string) =>
      web.includes(v) ? v : v.replace(`https://${host}`, `http://${host}`);
    const pairs = r.pairs
      .filter(([, v]) => !web.includes(v))
      .filter(([k]) => !o.olderGit || !k.endsWith(".proactiveAuth"))
      .map(([k, v]): [string, string] => [plain(k), plain(v)]);
    const env = {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      HOME: h,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
      http_proxy: `http://127.0.0.1:${srv.port}`,
      ...r.env,
      ...agentGitEnv(undefined, pairs),
    };
    let args = ["ls-remote", remote];
    if (o.lfs) {
      const repo = path.join(h, "repo");
      spawnSync("git", ["init", "-q", repo], {
        timeout: 90_000,
        killSignal: "SIGKILL",
      });
      spawnSync("git", ["-C", repo, "remote", "add", "origin", remote], {
        timeout: 90_000,
        killSignal: "SIGKILL",
      });
      args = ["-C", repo, "lfs", "locks"];
    }
    const code = await new Promise<number | null>((done) => {
      spawn("git", args, { env }).on("close", done);
    });
    srv.close();
    return { seen: srv.seen, logins: srv.seen.map((x) => x.login), code };
  }

  const insteadOf = (from: string) =>
    `[url "http://person:persons-own@github.com/"]\n\tinsteadOf = ${from}\n`;

  const WAYS: [string, Ask][] = [
    ["a netrc login", { netrc: true }],
    ["a netrc login, older git", { netrc: true, olderGit: true }],
    [
      "a netrc login, gist",
      { netrc: true, remote: "http://gist.github.com/a.git" },
    ],
    [
      "a login in the remote address",
      { remote: "http://person:persons-own@github.com/o/r.git" },
    ],
    [
      "a login in a git config rewrite",
      { config: insteadOf("http://github.com/") },
    ],
    [
      "a login in a rewrite of the SSH form",
      {
        config: insteadOf("git@github.com:"),
        remote: "http://github.com/o/r.git",
      },
    ],
    [
      "a user in the address with a netrc login",
      { netrc: true, remote: "http://person@github.com/o/r.git" },
    ],
  ];

  describe.each(["good", "unreadable"] as const)("%s token", (token) => {
    const mine = token === "good" ? AGENT_LOGIN : DUMMY_LOGIN;

    it.each(WAYS)("git: %s", async (_n, way) => {
      const { logins } = await ask({ ...way, token });
      for (const login of logins) expect(["none", mine]).toContain(login);
    });

    it.each(WAYS.filter(([n]) => !n.includes("older")))(
      "git lfs: %s",
      async (_n, way) => {
        if (
          spawnSync("git", ["lfs", "version"], {
            timeout: 90_000,
            killSignal: "SIGKILL",
          }).status !== 0
        )
          return;
        const { logins } = await ask({ ...way, token, lfs: true });
        expect(logins.length).toBeGreaterThan(0);
        for (const login of logins) expect(["none", mine]).toContain(login);
      },
    );
  });

  it("the good token is what github.com is sent", async () => {
    const { logins } = await ask({ netrc: true });
    expect(logins).toContain(AGENT_LOGIN);
  });

  it.each([false, true])(
    "a redirect to another host does not carry the token (lfs: %s)",
    async (lfs) => {
      if (
        lfs &&
        spawnSync("git", ["lfs", "version"], {
          timeout: 90_000,
          killSignal: "SIGKILL",
        }).status !== 0
      )
        return;
      const { seen } = await ask({ redirectTo: "other.example", lfs });
      expect(seen.map((x) => x.host)).toContain("github.com");
      const there = seen.filter((x) => x.host === "other.example");
      expect(there.filter((x) => x.login !== "none")).toEqual([]);
    },
  );

  it("an http or www remote is read as https", async () => {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-http-"));
    tmps.push(h);
    const r = await agentGithubEnv("file:/nonexistent/gh-2568", {});
    for (const remote of [
      "http://github.com/o/r.git",
      "https://www.github.com/o/r.git",
    ])
      expect(
        gitIn(h, { ...r.env, ...agentGitEnv(undefined, r.pairs) }, [
          "ls-remote",
          "--get-url",
          remote,
        ]).stdout.trim(),
      ).toBe("https://github.com/o/r.git");
  });

  it("the shell script builds the header from the variable, and holds no token", async () => {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-hold-"));
    tmps.push(h);
    const f = files();
    saveGithubToken(TOKEN, f.deps);
    const r = await agentGithubEnv(f.source(), {});
    const git = agentGitEnv(undefined, r.pairs);
    const text = envHoldScript(DEFAULT_ENV_HOLD, [], Object.keys(r.env), git);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(b64(TOKEN));
    const script = path.join(h, "hold.sh");
    fs.writeFileSync(script, text);
    const long = "l".repeat(120);
    for (const sh of SHELLS) {
      const out = runShell(
        sh,
        [
          "-c",
          `. "${script}"; git config --get-all http.https://github.com/.extraheader`,
        ],
        {
          PATH: "/usr/bin:/bin",
          HOME: h,
          GIT_CONFIG_NOSYSTEM: "1",
          ...r.env,
          DEN_AGENT_GH_TOKEN: long,
        },
      ).stdout;
      expect(out.trim().split("\n").pop()).toBe(
        `Authorization: Basic ${b64(long)}`,
      );
    }
  });

  it("gist never asks the person's helper", async () => {
    const h = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-gist-"));
    tmps.push(h);
    fs.writeFileSync(
      path.join(h, "helper.sh"),
      '#!/bin/sh\n[ "$1" = get ] && echo username=person && echo password=persons-own\n',
      { mode: 0o755 },
    );
    fs.writeFileSync(
      path.join(h, ".gitconfig"),
      `[credential]\n\thelper = ${path.join(h, "helper.sh")}\n`,
    );
    const r = await agentGithubEnv("file:/nonexistent/gh-2568", {});
    const out = gitIn(
      h,
      { ...r.env, ...agentGitEnv(undefined, r.pairs) },
      ["credential", "fill"],
      "protocol=https\nhost=gist.github.com\n\n",
    );
    expect(out.stdout).not.toContain("persons-own");
  });
});
