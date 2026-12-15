import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parse as parseYaml } from "yaml";
import {
  runningDenVersion,
  writeDistribution,
} from "../../../src/distribution/create.js";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp = "";
let dist = "";
let env: NodeJS.ProcessEnv = {};
let projectRepos: typeof import("../../../src/projects/project-repos.js").projectRepos;
const savedRoot = process.env.DEN_ROOT;

function git(cwd: string, ...args: string[]): void {
  const r = spawnSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.test",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, env, encoding: "utf-8" },
  );
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
}

function add(spec: string, name: string): { ok?: boolean; repo?: string } {
  const r = spawnSync(
    path.join(dist, "bin", "acme"),
    [
      "repo",
      "add",
      spec,
      "--name",
      name,
      "--no-run",
      "-w",
      "shop",
      "--json",
    ],
    { cwd: tmp, env, encoding: "utf-8", timeout: 90_000 },
  );
  return JSON.parse(r.stdout) as { ok?: boolean; repo?: string };
}

const catalog = () =>
  parseYaml(
    fs.readFileSync(
      path.join(dist, "config", "local", "service-catalog.yml"),
      "utf-8",
    ),
  ) as Record<string, { gh: string }>;

beforeAll(async () => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-name-")),
  );
  dist = path.join(tmp, "acme");
  writeDistribution(dist, {
    name: "acme",
    denVersion: runningDenVersion(ENGINE),
  });
  fs.mkdirSync(path.join(dist, "node_modules", "@monster-orange"), {
    recursive: true,
  });
  fs.symlinkSync(
    ENGINE,
    path.join(dist, "node_modules", "@monster-orange", "den"),
  );
  const bare = path.join(tmp, "remote.git");
  const config = path.join(tmp, "gitconfig");
  fs.writeFileSync(
    config,
    [
      `[url "file://${bare}"]`,
      "\tinsteadOf = https://github.com/acme/app.git",
      "\tinsteadOf = git@github.com:acme/tool",
      "\tinsteadOf = ssh://git@github.com/acme/lib.git",
      "",
    ].join("\n"),
  );
  for (const [k, v] of Object.entries(process.env))
    if (!/^(DEN_(?!LOGIN_SHELL$|RUNTIME_DIRS$)|ACME_)/.test(k)) env[k] = v;
  env = {
    ...env,
    HOME: path.join(tmp, "home"),
    ACME_HOME: path.join(tmp, "acme-home"),
    NO_COLOR: "1",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: config,
  };
  fs.mkdirSync(path.join(tmp, "home"));
  const src = path.join(tmp, "src-repo");
  fs.mkdirSync(src);
  git(src, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(src, "README.md"), "hello\n");
  git(src, "add", ".");
  git(src, "commit", "-qm", "one");
  git(tmp, "clone", "-q", "--bare", src, bare);
  process.env.DEN_ROOT = dist;
  ({ projectRepos } = await import("../../../src/projects/project-repos.js"));
});

afterAll(() => {
  if (savedRoot === undefined) delete process.env.DEN_ROOT;
  else process.env.DEN_ROOT = savedRoot;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("repo add records the GitHub name (issue 2755)", () => {
  it.each([
    ["https", "https://github.com/acme/app.git", "web", "acme/app"],
    ["git@", "git@github.com:acme/tool", "helper", "acme/tool"],
    ["ssh://", "ssh://git@github.com/acme/lib.git", "shared", "acme/lib"],
  ])("a %s clone URL, under another name", (_kind, spec, name, gh) => {
    expect(add(spec, name)).toMatchObject({ ok: true, repo: name });
    expect(catalog()[name].gh).toBe(gh);
    expect(projectRepos("shop")).toContain(gh);
  });

  it("a remote that isn't on GitHub records none", () => {
    expect(add(`file://${tmp}/remote.git`, "elsewhere")).toMatchObject({
      ok: true,
    });
    expect(catalog()["elsewhere"].gh).toBe("");
  });

  it("a local checkout with an ssh:// origin, and its project may watch it", () => {
    const dir = path.join(tmp, "checkout");
    git(tmp, "clone", "-q", path.join(tmp, "remote.git"), dir);
    git(dir, "remote", "set-url", "origin", "ssh://git@github.com/acme/site");
    expect(add(dir, "site")).toMatchObject({ ok: true });
    expect(catalog()["site"].gh).toBe("acme/site");
    expect(projectRepos("shop")).toContain("acme/site");
  });
});
