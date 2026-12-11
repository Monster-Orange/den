import { beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");
const NOW = Date.parse("2026-12-10T19:20:00Z");
const FILES = [
  "examples/distribution/package.json",
  "package-lock.json",
  "package.json",
];

interface Status {
  context: string;
  state: string;
  description?: string;
  target_url?: string;
  created_at?: string;
}
interface Run {
  displayTitle: string;
  status: string;
  conclusion: string;
  url: string;
  databaseId: number;
}
interface World {
  statuses: Status[];
  runs?: Run[];
  jobs?: { name: string; conclusion: string }[];
  dispatchFails?: boolean;
}

let dir: string;
let work: string;
let key: string;
let dev: string;
let posted: Status[];
let dispatched: string[][];
let alerts: Record<string, string>[];

const sh = (cwd: string, ...a: string[]) =>
  execFileSync("git", a, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

const commit = (msg: string) => {
  sh(work, "add", "-A");
  sh(work, "commit", "-qm", msg);
  return sh(work, "rev-parse", "HEAD");
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "promote-"));
  work = path.join(dir, "work");
  const origin = path.join(dir, "origin.git");
  sh(dir, "init", "-q", "--bare", "-b", "main", origin);
  sh(dir, "init", "-q", "-b", "main", work);
  for (const [k, v] of [
    ["user.email", "t@example.test"],
    ["user.name", "t"],
    ["commit.gpgsign", "false"],
    ["tag.gpgsign", "false"],
  ])
    sh(work, "config", k, v);
  sh(work, "remote", "add", "origin", origin);
  key = path.join(dir, "k");
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
  const json = (f: string, o: unknown) => {
    fs.mkdirSync(path.dirname(path.join(work, f)), { recursive: true });
    fs.writeFileSync(path.join(work, f), `${JSON.stringify(o, null, 2)}\n`);
  };
  const v = "9.8.7-dev.1";
  json("package.json", { name: "@o/p", version: v });
  json("package-lock.json", {
    name: "@o/p",
    version: v,
    packages: { "": { version: v } },
  });
  json("examples/distribution/package.json", { dependencies: { "@o/p": v } });
  fs.mkdirSync(path.join(work, ".github"));
  fs.writeFileSync(
    path.join(work, ".github/release-signers"),
    `agents namespaces="git" ${fs.readFileSync(`${key}.pub`, "utf8")}`,
  );
  dev = commit("dev");
  sh(work, "tag", "-a", "-m", "v9.8.7-dev.1", "v9.8.7-dev.1", dev);
  sh(work, "push", "-q", "origin", "main", "v9.8.7-dev.1");
});

const tick = (world: World) => {
  const js = `
    import { execFileSync } from "node:child_process";
    const m = await import("./scripts/train-promote.mjs");
    const w = ${JSON.stringify(world)};
    const posted = [], dispatched = [], alerts = [];
    const git = (args, o = {}) => execFileSync("git", args, {
      cwd: ${JSON.stringify(work)}, encoding: "utf8", input: o.input,
      env: { ...(o.env ?? process.env), GIT_CONFIG_GLOBAL: "/dev/null" },
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
    const result = await m.runPromote({
      git,
      root: ${JSON.stringify(work)},
      signingKey: ${JSON.stringify(key)},
      lockDir: ${JSON.stringify(path.join(dir, "lock"))},
      now: () => ${NOW},
      out: () => {},
      statuses: async () => w.statuses,
      post: async (sha, s) => { posted.push({ sha, ...s }); },
      dispatch: async (sha) => {
        if (w.dispatchFails) throw new Error("no");
        dispatched.push(["promote", sha]);
      },
      runs: async () => w.runs ?? [],
      jobs: async () => w.jobs ?? [],
      link: "https://example.test/release.yml",
      alert: async (a) => { alerts.push(a); },
    });
    console.log(JSON.stringify({ result, posted, dispatched, alerts }));`;
  const r = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "-e", js], {
      cwd: ROOT,
      encoding: "utf8",
    }),
  );
  posted = r.posted;
  dispatched = r.dispatched;
  alerts = r.alerts;
  return r.result as { code: string; step?: string; sha?: string };
};

const relHead = () =>
  sh(work, "ls-remote", "origin", "refs/heads/rel/9.8.7").split(/\s/)[0];
const bed = (
  state: string,
  description = "bed PASS for v9.8.7-dev.1",
): Status => ({ context: "release/bed", state, description });
const promote = (state: string, created_at: string): Status => ({
  context: "release/promote",
  state,
  created_at,
});

describe("issue 2477 criterion 1: a bed success promotes", () => {
  it("makes a signed version-only commit on rel/X.Y.Z and dispatches that sha", () => {
    const r = tick({ statuses: [bed("success")] });
    const sha = relHead();
    expect(r).toMatchObject({ code: "dispatched", sha });
    expect(sh(work, "rev-parse", `${sha}^`)).toBe(dev);
    expect(
      sh(work, "diff", "--name-only", dev, sha).split("\n").sort(),
    ).toEqual(FILES);
    expect(sh(work, "cat-file", "commit", sha)).toContain("gpgsig");
    expect(JSON.parse(sh(work, "show", `${sha}:package.json`)).version).toBe(
      "9.8.7",
    );
    expect(dispatched).toEqual([["promote", sha]]);
    expect(posted).toMatchObject([
      { sha: dev, context: "release/promote", state: "pending" },
    ]);
  });

  it("does not dispatch twice while its run is going", () => {
    tick({ statuses: [bed("success")] });
    const sha = relHead();
    const r = tick({
      statuses: [bed("success"), promote("pending", "2026-12-10T19:19:00Z")],
      runs: [
        {
          displayTitle: `release ${sha}`,
          status: "in_progress",
          conclusion: "",
          url: "u",
          databaseId: 1,
        },
      ],
    });
    expect(r.code).toBe("running");
    expect(dispatched).toEqual([]);
    expect(posted).toEqual([]);
  });
});

describe("issue 2477 criterion 2: no pass, nothing happens", () => {
  it.each([[[]], [[bed("failure")]], [[bed("pending")]]])(
    "statuses %j leave the repository alone",
    (statuses) => {
      expect(tick({ statuses }).code).toBe("no-pass");
      expect(relHead()).toBe("");
      expect(dispatched).toEqual([]);
      expect(posted).toEqual([]);
    },
  );

  it("a failure newer than a success is a failure", () => {
    expect(tick({ statuses: [bed("failure"), bed("success")] }).code).toBe(
      "no-pass",
    );
  });

  it.each([
    "bed PASS (+2 FAIL_TO_RUN) for v9.8.7-dev.1",
    "bed PASS for v9.8.7-dev.1 with a waiver",
    "bed PASS for v9.8.7-dev.11",
    "",
  ])("a success that is not a clean PASS of this tag: %j", (description) => {
    expect(tick({ statuses: [bed("success", description)] }).code).toBe(
      "bed-not-clean",
    );
    expect(relHead()).toBe("");
    expect(dispatched).toEqual([]);
  });

  it("a released version is left alone", () => {
    sh(work, "tag", "v9.8.7", dev);
    sh(work, "push", "-q", "origin", "v9.8.7");
    expect(tick({ statuses: [bed("success")] }).code).toBe("released");
    expect(dispatched).toEqual([]);
  });
});

describe("issue 2477 criterion 3: a refused step is recorded with step and code", () => {
  const failed = (step: string, code: string) => [
    {
      sha: dev,
      context: "release/promote",
      state: "failure",
      description: `step=${step} code=${code}`,
    },
  ];

  it("a dispatch that fails", () => {
    const r = tick({ statuses: [bed("success")], dispatchFails: true });
    expect(r).toMatchObject({ code: "failed", step: "dispatch" });
    expect(posted.at(-1)).toMatchObject(
      failed("dispatch", "dispatch-failed")[0],
    );
  });

  it("a rel branch holding other work is refused, never forced", () => {
    sh(work, "checkout", "-q", "-b", "other", dev);
    fs.writeFileSync(path.join(work, "x.txt"), "x\n");
    const other = commit("other");
    sh(work, "push", "-q", "origin", "other:refs/heads/rel/9.8.7");
    const r = tick({ statuses: [bed("success")] });
    expect(r).toMatchObject({ code: "failed", step: "rel-branch" });
    expect(relHead()).toBe(other);
    expect(posted).toMatchObject(failed("rel-branch", "rel-branch-differs"));
    expect(dispatched).toEqual([]);
  });

  it("a release run that fails names its job and links the run", () => {
    tick({ statuses: [bed("success")] });
    const sha = relHead();
    tick({
      statuses: [bed("success"), promote("pending", "2026-12-10T19:19:00Z")],
      runs: [
        {
          displayTitle: `release ${sha}`,
          status: "completed",
          conclusion: "failure",
          url: "https://example.test/run/7",
          databaseId: 7,
        },
      ],
      jobs: [
        { name: "check", conclusion: "success" },
        { name: "tested", conclusion: "failure" },
      ],
    });
    expect(posted).toMatchObject([
      {
        ...failed("tested", "run-failure")[0],
        target_url: "https://example.test/run/7",
      },
    ]);
  });

  it("a dispatch that starts no run in 15 minutes", () => {
    tick({
      statuses: [bed("success"), promote("pending", "2026-12-10T19:04:00Z")],
    });
    expect(posted).toMatchObject(failed("dispatch", "run-missing"));
  });

  it("a refusal goes to the train's alert hook, once", () => {
    tick({ statuses: [bed("success")], dispatchFails: true });
    expect(alerts).toEqual([
      {
        step: "dispatch",
        code: "dispatch-failed",
        link: "https://example.test/release.yml",
      },
    ]);
    tick({
      statuses: [bed("success"), promote("failure", "2026-12-10T19:04:00Z")],
    });
    expect(alerts).toEqual([]);
  });

  it("a recorded failure is not retried by itself", () => {
    const r = tick({
      statuses: [bed("success"), promote("failure", "2026-12-10T19:04:00Z")],
    });
    expect(r.code).toBe("refused-before");
    expect(dispatched).toEqual([]);
    expect(posted).toEqual([]);
  });
});
