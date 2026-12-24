import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  MANAGED_FILES,
  backfill,
  managedText,
  type ManagedDeps,
  type OpenPrAsk,
} from "../../../src/projects/managed-files/managed-files";
import {
  joinTick,
  managedHash,
  openPrViaClone,
} from "../../../src/projects/managed-files/managed-run";
import { managedFilesDoctor } from "../../../src/projects/managed-files/managed-doctor";
import { countsFile } from "../../../src/projects/managed-files/managed-counts";
import {
  AGENT_GIT_EMAIL_DEFAULT,
  AGENT_GIT_NAME_DEFAULT,
  agentGitIdentity,
  gitSigningBlock,
} from "../../../src/shared/agents/git-signing";
import {
  checkSettingChange,
  runSettingChange,
  type SettingChangeDeps,
} from "../../../src/ui/cli/setting-change";
import type { DenConfig } from "../../../src/shared/den-config";
import type { GhResponse } from "../../../src/github/watch/gh-http";
import * as yaml from "yaml";
import { tempDirs } from "../../temp-dirs";

const makeTemp = tempDirs();

const NOW = Date.parse("2026-12-06T12:00:00Z");
const ok = (body: unknown): GhResponse => ({ status: 200, headers: {}, body });
const none: GhResponse = { status: 404, headers: {}, body: null };
const tmp = () => makeTemp("mf-2315-");
const sleep = async () => {};

type Repo = { current?: boolean; pushedAt?: string };

function fake(repos: Record<string, Repo>, canCommit = true) {
  const opened: OpenPrAsk[] = [];
  const deps: ManagedDeps = {
    get: async (p) => {
      const m = /^repos\/([^/]+\/[^/?]+)(?:\/(.*))?$/.exec(p);
      const r = m && repos[m[1]];
      if (!m || !r) return none;
      const rest = m[2] ?? "";
      if (rest === "")
        return ok({
          default_branch: "main",
          pushed_at: r.pushedAt ?? new Date(NOW - 86_400_000).toISOString(),
        });
      if (rest.startsWith("branches/")) return none;
      if (rest.startsWith("contents/")) {
        const file = rest.slice(9).split("?ref=")[0];
        if (!r.current) return none;
        const f = MANAGED_FILES.find((x) => x.path === file);
        return f
          ? ok({
              encoding: "base64",
              content: Buffer.from(managedText(f.source)).toString("base64"),
            })
          : none;
      }
      if (rest.startsWith("pulls?state=open")) return ok([]);
      return none;
    },
    mayCall: () => true,
    noteAnswer: () => {},
    openPr: async (a) => {
      opened.push(a);
      return { ok: true, number: 100 + opened.length, url: "u" };
    },
    now: () => NOW,
    canCommit: () => canCommit,
  };
  return { deps, opened };
}

const stateOf = (dir: string) =>
  JSON.parse(
    fs.readFileSync(path.join(dir, "managed-files", "state.json"), "utf-8"),
  );

describe("issue 2315: the server's first check opens what backfill would", () => {
  it("no state file, two repos: one PR for the repo missing the files, both end up done", async () => {
    const f = fake({ "o/missing": {}, "o/current": { current: true } });
    const dir = tmp();
    const r = await joinTick({
      stateDir: dir,
      repos: () => ["o/missing", "o/current"],
      deps: f.deps,
      sleep,
      now: () => NOW,
    });
    expect(r.opened).toEqual(["o/missing"]);
    expect(f.opened.map((o) => o.repo)).toEqual(["o/missing"]);
    expect(Object.keys(stateOf(dir).done).sort()).toEqual([
      "o/current",
      "o/missing",
    ]);
  });

  it("a 0.4.100 state file (all done, the files missing) is checked once: the PR opens", async () => {
    const f = fake({ "o/a": {} });
    const dir = tmp();
    fs.mkdirSync(path.join(dir, "managed-files"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "managed-files", "state.json"),
      JSON.stringify({ done: { "o/a": managedHash() }, failed: {} }),
    );
    const r = await joinTick({
      stateDir: dir,
      repos: () => ["o/a"],
      deps: f.deps,
      sleep,
      now: () => NOW,
    });
    expect(r.opened).toEqual(["o/a"]);
    const again = await joinTick({
      stateDir: dir,
      repos: () => ["o/a"],
      deps: f.deps,
      sleep,
      now: () => NOW,
    });
    expect(again.opened).toEqual([]);
    expect(f.opened).toHaveLength(1);
  });

  it("an idle repo (no push in 90 days) gets no PR and is looked at again later", async () => {
    const f = fake({
      "o/old": { pushedAt: new Date(NOW - 91 * 86_400_000).toISOString() },
    });
    const dir = tmp();
    const r = await joinTick({
      stateDir: dir,
      repos: () => ["o/old"],
      deps: f.deps,
      sleep,
      now: () => NOW,
    });
    expect(r.opened).toEqual([]);
    expect(stateOf(dir).done["o/old"]).toBeUndefined();
  });

  it("the pause between PRs is kept", async () => {
    const f = fake({ "o/a": {}, "o/b": {} });
    const slept: number[] = [];
    await joinTick({
      stateDir: tmp(),
      repos: () => ["o/a", "o/b"],
      deps: f.deps,
      sleep: async (ms) => void slept.push(ms),
      now: () => NOW,
    });
    expect(slept).toHaveLength(2);
    expect(slept.every((ms) => ms > 0)).toBe(true);
  });

  it("a rate limit stops the run and leaves the rest undone", async () => {
    const f = fake({ "o/a": {}, "o/b": {} });
    let calls = 0;
    f.deps.mayCall = () => calls++ < 2;
    const dir = tmp();
    await joinTick({
      stateDir: dir,
      repos: () => ["o/a", "o/b"],
      deps: f.deps,
      sleep,
      now: () => NOW,
    });
    expect(f.opened).toHaveLength(0);
    expect(stateOf(dir).done["o/b"]).toBeUndefined();
  });

  it("one log line per repo that opened or failed, naming the repo and the PR or error", async () => {
    const f = fake({ "o/a": {}, "o/b": {} });
    f.deps.openPr = async (a) =>
      a.repo === "o/a"
        ? { ok: true, number: 7, url: "https://x/pull/7" }
        : { ok: false, error: "boom" };
    const lines: string[] = [];
    await joinTick({
      stateDir: tmp(),
      repos: () => ["o/a", "o/b"],
      deps: f.deps,
      sleep,
      now: () => NOW,
      log: (l) => void lines.push(l),
    });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("o/a");
    expect(lines[0]).toContain("7");
    expect(lines[1]).toContain("o/b");
    expect(lines[1]).toContain("boom");
  });

  it("with no agents' identity the first run calls no one and stays pending", async () => {
    const f = fake({ "o/a": {} }, false);
    const dir = tmp();
    const r = await joinTick({
      stateDir: dir,
      repos: () => ["o/a"],
      deps: f.deps,
      sleep,
      now: () => NOW,
    });
    expect(r.opened).toEqual([]);
    expect(f.opened).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, "managed-files", "state.json"))).toBe(
      false,
    );
  });
});

describe("issue 2315: backfill refuses without the agents' identity", () => {
  it("every repo is a refused row with the code and the reason, and nothing is opened", async () => {
    const f = fake({ "o/a": {}, "o/b": {} }, false);
    const rows = await backfill(["o/a", "o/b"], f.deps, {
      sleep,
      pauseMs: 0,
      idleDays: 90,
    });
    expect(rows.map((r) => [r.repo, r.code, r.error])).toEqual([
      ["o/a", "refused", "no agents' git identity"],
      ["o/b", "refused", "no agents' git identity"],
    ]);
    expect(f.opened).toHaveLength(0);
  });
});

describe("issue 2315: the commit is the agents', signed, never the machine's user", () => {
  const GIT_ENV = /^(GIT_(AUTHOR|COMMITTER)_|GIT_CONFIG_(COUNT|KEY_|VALUE_))/;
  let kept: Record<string, string> = {};
  beforeAll(() => {
    kept = {};
    for (const k of Object.keys(process.env))
      if (GIT_ENV.test(k)) {
        kept[k] = process.env[k] as string;
        delete process.env[k];
      }
  });
  afterAll(() => {
    Object.assign(process.env, kept);
  });
  function repoWithPerson() {
    const root = tmp();
    const sh = (cwd: string, ...a: string[]) =>
      execFileSync("git", a, {
        timeout: 90_000,
        killSignal: "SIGKILL",
        cwd,
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      });
    const bare = path.join(root, "remote.git");
    const clone = path.join(root, "clone");
    sh(root, "init", "-q", "--bare", "-b", "main", bare);
    sh(root, "clone", "-q", bare, clone);
    sh(clone, "config", "user.email", "person@person.invalid");
    sh(clone, "config", "user.name", "person-x");
    sh(clone, "config", "commit.gpgsign", "false");
    fs.writeFileSync(path.join(clone, "a.txt"), "a");
    sh(clone, "add", "a.txt");
    sh(clone, "commit", "-q", "-m", "a");
    sh(clone, "push", "-q", "origin", "main");
    const keyDir = path.join(root, "key");
    fs.mkdirSync(keyDir);
    const key = path.join(keyDir, "id_ed25519");
    execFileSync(
      "ssh-keygen",
      ["-q", "-t", "ed25519", "-N", "", "-C", "t", "-f", key],
      { timeout: 90_000, killSignal: "SIGKILL" },
    );
    const pub = fs.readFileSync(`${key}.pub`, "utf8").trim().split(/\s+/);
    const allowed = path.join(keyDir, "allowed_signers");
    fs.writeFileSync(
      allowed,
      `agents@x.invalid namespaces="git" ${pub[0]} ${pub[1]}\n`,
    );
    return { sh, bare, clone, key, allowed };
  }
  const gh = (async () => ({
    code: 0,
    stdout: "https://github.com/o/r/pull/9\n",
    stderr: "",
  })) as never;
  const ask = {
    repo: "o/r",
    base: "main",
    branch: "den/managed-files",
    title: "t",
    body: "b",
    files: [{ path: ".github/workflows/x.yml", text: "x" }],
  };

  it("author and committer are the agents', and the signature verifies with their key", async () => {
    const t = repoWithPerson();
    const who = {
      name: "Den agents",
      email: "den-agents@noreply.invalid",
      signingKey: t.key,
    };
    const r = await openPrViaClone(
      () => t.clone,
      gh,
      () => who,
    )(ask);
    expect(r).toMatchObject({ ok: true, number: 9 });
    const branch = t
      .sh(t.bare, "branch", "--list", "den/managed-files*")
      .trim();
    expect(branch).not.toBe("");
    const ref = branch.replace(/^\*?\s*/, "");
    expect(
      t.sh(t.bare, "log", "-1", "--format=%an|%ae|%cn|%ce", ref).trim(),
    ).toBe(
      "Den agents|den-agents@noreply.invalid|Den agents|den-agents@noreply.invalid",
    );
    expect(
      t
        .sh(
          t.bare,
          "-c",
          `gpg.ssh.allowedSignersFile=${t.allowed}`,
          "log",
          "-1",
          "--format=%G?",
          ref,
        )
        .trim(),
    ).toBe("G");
  });

  it("issue 2856: with no agents' name or email set, the clone's own identity is kept and the agents' key still signs", async () => {
    const t = repoWithPerson();
    const r = await openPrViaClone(
      () => t.clone,
      gh,
      () => ({ signingKey: t.key }) as never,
    )(ask);
    expect(r).toMatchObject({ ok: true, number: 9 });
    const ref = t
      .sh(t.bare, "branch", "--list", "den/managed-files*")
      .trim()
      .replace(/^\*?\s*/, "");
    expect(
      t.sh(t.bare, "log", "-1", "--format=%an|%ae|%cn|%ce", ref).trim(),
    ).toBe("person-x|person@person.invalid|person-x|person@person.invalid");
    expect(
      t
        .sh(
          t.bare,
          "-c",
          `gpg.ssh.allowedSignersFile=${t.allowed}`,
          "log",
          "-1",
          "--format=%G?",
          ref,
        )
        .trim(),
    ).toBe("G");
  });

  it("with no agents' key: no commit, no push, and a refused result", async () => {
    const t = repoWithPerson();
    const r = await openPrViaClone(
      () => t.clone,
      gh,
      () => null,
    )(ask);
    expect(r).toMatchObject({ ok: false, refused: true });
    expect(t.sh(t.bare, "branch", "--list", "den/managed-files*").trim()).toBe(
      "",
    );
    expect(t.sh(t.clone, "log", "-1", "--format=%an").trim()).toBe("person-x");
  });
});

describe("issue 2315: the agents' name and email are Settings", () => {
  it("defaults are the packaged name and a no-reply email; the block's own values win", () => {
    expect(agentGitIdentity(undefined)).toEqual({
      name: AGENT_GIT_NAME_DEFAULT,
      email: AGENT_GIT_EMAIL_DEFAULT,
    });
    expect(AGENT_GIT_EMAIL_DEFAULT).toMatch(/noreply/);
    const b = gitSigningBlock({ name: "Crew", email: "crew@noreply.invalid" });
    expect(agentGitIdentity(b)).toEqual({
      name: "Crew",
      email: "crew@noreply.invalid",
    });
  });

  it("a mail address that is not one is refused", () => {
    expect(() => gitSigningBlock({ email: "not an email" })).toThrow();
  });

  describe("setting_change", () => {
    const dir = tmp();
    const deps = (): SettingChangeDeps => ({
      userFile: path.join(dir, "config", "local", "user.yml"),
      backupDir: path.join(dir, "state", "settings-backups"),
      denConfig: () => ({}) as DenConfig,
      audit: () => {},
      now: () => "2026-12-06T08:00:00.000Z",
    });
    fs.mkdirSync(path.dirname(deps().userFile), { recursive: true });
    fs.writeFileSync(deps().userFile, "editor: code\n");
    const read = () => yaml.parse(fs.readFileSync(deps().userFile, "utf-8"));

    it("writes agents.git.name and agents.git.email, and null puts the default back", () => {
      expect(
        runSettingChange(deps(), {
          key: "agents.git.name",
          value: "Crew",
          reason: "2315",
        }).ok,
      ).toBe(true);
      expect(
        runSettingChange(deps(), {
          key: "agents.git.email",
          value: "crew@noreply.invalid",
          reason: "2315",
        }).ok,
      ).toBe(true);
      expect(read().agents.git).toEqual({
        name: "Crew",
        email: "crew@noreply.invalid",
      });
      expect(
        runSettingChange(deps(), {
          key: "agents.git.name",
          value: null,
          reason: "2315",
        }).ok,
      ).toBe(true);
      expect(read().agents.git).toEqual({ email: "crew@noreply.invalid" });
    });

    it("a bad email is refused and nothing is written", () => {
      const before = fs.readFileSync(deps().userFile, "utf-8");
      const c = checkSettingChange(deps(), {
        key: "agents.git.email",
        value: "nope",
        reason: "2315",
      });
      expect(c.ok).toBe(false);
      expect(fs.readFileSync(deps().userFile, "utf-8")).toBe(before);
    });
  });
});

const counted = (missing: number): string => {
  const dir = tmp();
  fs.mkdirSync(path.dirname(countsFile(dir)), { recursive: true });
  fs.writeFileSync(
    countsFile(dir),
    JSON.stringify({
      at: new Date().toISOString(),
      missing,
      stale: 0,
      projects: {},
    }),
  );
  return dir;
};

describe("issue 2315: Doctor names the missing Setting", () => {
  it("with no agents' key a finding names agents.git.signing_key", () => {
    const d = managedFilesDoctor(counted(1), {
      who: () => null,
      repos: () => ["o/a"],
    });
    const c = d.checks.find((x) => x.id === "managed-files:identity");
    expect(c?.status).toBe("warn");
    expect(JSON.stringify(c)).toContain("agents.git.signing_key");
  });

  it("with a key there is no such finding", () => {
    const d = managedFilesDoctor(counted(1), {
      who: () => ({ name: "n", email: "e@x.invalid", signingKey: "/k" }),
      repos: () => ["o/a"],
    });
    expect(
      d.checks.find((x) => x.id === "managed-files:identity"),
    ).toBeUndefined();
  });

  it.each([
    ["not checked yet", () => tmp()],
    ["every repo has the files", () => counted(0)],
  ])("with no key and %s there is no such finding", (_, dir) => {
    const d = managedFilesDoctor(dir(), {
      who: () => null,
      repos: () => ["o/a"],
    });
    expect(
      d.checks.find((x) => x.id === "managed-files:identity"),
    ).toBeUndefined();
  });

  it("a Den with no project repos has no such finding", () => {
    const d = managedFilesDoctor(counted(1), {
      who: () => null,
      repos: () => [],
    });
    expect(
      d.checks.find((x) => x.id === "managed-files:identity"),
    ).toBeUndefined();
  });
});
