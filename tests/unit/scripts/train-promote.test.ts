import { beforeEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { tempDirs } from "../../temp-dirs";

const makeTemp = tempDirs();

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
  creator?: { login: string };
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
  fetchFails?: boolean;
  bySha?: Record<string, Status[]>;
  creators?: string[];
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
    timeout: 90_000,
    killSignal: "SIGKILL",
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
  dir = makeTemp("promote-");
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
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key], {
    timeout: 90_000,
    killSignal: "SIGKILL",
  });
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
    const real = (args, o = {}) => execFileSync("git", args, {
      cwd: ${JSON.stringify(work)}, encoding: "utf8", input: o.input,
      env: { ...(o.env ?? process.env), GIT_CONFIG_GLOBAL: "/dev/null" },
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
    const git = (args, o) => {
      if (w.fetchFails && args[0] === "fetch") throw new Error("offline");
      return real(args, o);
    };
    const result = await m.runPromote({
      git,
      root: ${JSON.stringify(work)},
      signingKey: ${JSON.stringify(key)},
      lockDir: ${JSON.stringify(path.join(dir, "lock"))},
      now: () => ${NOW},
      out: () => {},
      creators: w.creators ?? ["tester"],
      statuses: async (sha) => (w.bySha && w.bySha[sha]) ?? w.statuses,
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
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: ROOT,
      encoding: "utf8",
    }),
  );
  posted = r.posted;
  dispatched = r.dispatched;
  alerts = r.alerts;
  return r.result as { code: string; step?: string; sha?: string };
};

const relHead = (tag = "9.8.7-dev.1") =>
  sh(work, "ls-remote", "origin", `refs/heads/rel/${tag}`).split(/\s/)[0];
const bed = (
  state: string,
  description = "bed PASS for v9.8.7-dev.1",
  login = "tester",
): Status => ({
  context: "release/bed",
  state,
  description,
  creator: { login },
});
const promote = (state: string, created_at: string): Status => ({
  context: "release/promote",
  state,
  created_at,
});

describe("issue 2477 criterion 1: a bed success promotes", () => {
  it("makes a signed version-only commit on rel/X.Y.Z-dev.N and dispatches that sha", () => {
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

  it.each(["bed PASS for v9.8.7-dev.11", ""])(
    "a success that does not name this exact tag: %j",
    (description) => {
      expect(tick({ statuses: [bed("success", description)] }).code).toBe(
        "bed-other-tag",
      );
      expect(relHead()).toBe("");
      expect(dispatched).toEqual([]);
    },
  );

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
    sh(work, "push", "-q", "origin", "other:refs/heads/rel/9.8.7-dev.1");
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

const COUNTED = "bed PASS (+2 FAIL_TO_RUN) for v9.8.7-dev.1 (items, studio)";
const item = (
  n: number,
  state: string,
  description = "passed for v9.8.7-dev.1",
  login = "tester",
): Status => ({
  context: `release/bed-item/${n}`,
  state,
  description,
  creator: { login },
});
const requireOnMain = (text: string) => {
  fs.writeFileSync(path.join(work, ".github/release-required-items"), text);
  commit("require");
  sh(work, "push", "-q", "origin", "main");
};
const nextCandidate = () => {
  fs.writeFileSync(path.join(work, "y.txt"), "y\n");
  const at = commit("dev2");
  sh(work, "tag", "-a", "-m", "v9.8.7-dev.2", "v9.8.7-dev.2", at);
  sh(work, "push", "-q", "origin", "main", "v9.8.7-dev.2");
  return at;
};
const runFor = (sha: string, conclusion: string) => ({
  displayTitle: `release ${sha}`,
  status: "completed",
  conclusion,
  url: "https://example.test/run/9",
  databaseId: 9,
});

describe("issue 2477: the bed's state decides", () => {
  it("promotes a success with items that failed to run, and keeps the count", () => {
    expect(tick({ statuses: [bed("success", COUNTED)] }).code).toBe(
      "dispatched",
    );
    expect(posted.at(-1)?.description).toContain(`sha=${relHead()}`);
    expect(posted.at(-1)?.description).toContain("fail_to_run=2");
  });
});

describe("issue 2477: a required item the bed did not prove is refused", () => {
  beforeEach(() => requireOnMain("7\n"));

  it.each([
    ["bed-item-missing", []],
    ["bed-item-not-passed", [item(7, "failure")]],
    ["bed-item-not-passed", [item(7, "pending"), item(7, "success")]],
    ["bed-item-other-tag", [item(7, "success", "passed for v9.8.7-dev.2")]],
  ])("%s", (code, items) => {
    const r = tick({ statuses: [bed("success", COUNTED), ...items] });
    expect(r).toMatchObject({ code: "failed", step: "bed-item-7" });
    expect(posted.at(-1)?.description).toBe(
      `step=bed-item-7 code=${code} fail_to_run=2`,
    );
    expect(dispatched).toEqual([]);
    expect(relHead()).toBe("");
  });

  it("a proven item promotes", () => {
    expect(
      tick({ statuses: [bed("success", COUNTED), item(7, "success")] }).code,
    ).toBe("dispatched");
  });
});

describe("issue 2722: only a listed tester's status counts", () => {
  const refused = (code: string, step: string, world: World) => {
    expect(tick(world)).toMatchObject({ code: "failed", step });
    expect(posted.at(-1)?.description).toContain(`code=${code}`);
    expect(dispatched).toEqual([]);
    expect(relHead()).toBe("");
  };

  it("a verdict from an unlisted account makes no commit and starts nothing", () => {
    refused("bed-wrong-creator", "bed-creator", {
      statuses: [bed("success", undefined, "stranger")],
    });
  });

  it("a required item from an unlisted account is bed-item-wrong-creator", () => {
    requireOnMain("7\n");
    refused("bed-item-wrong-creator", "bed-item-7", {
      statuses: [bed("success"), item(7, "success", undefined, "stranger")],
    });
  });

  it("an empty tester list counts no PASS", () => {
    refused("no-bed-testers", "bed-creator", {
      statuses: [bed("success")],
      creators: [],
    });
  });

  it("a listed tester's verdict and item still promote", () => {
    requireOnMain("7\n");
    expect(
      tick({
        statuses: [bed("success"), item(7, "success")],
        creators: ["other", "tester"],
      }).code,
    ).toBe("dispatched");
  });

  it("a verdict that is not a success needs no tester", () => {
    expect(tick({ statuses: [], creators: [] }).code).toBe("no-pass");
  });
});

describe("issue 2477: a pending promote is followed to its end", () => {
  const pending = (sha: string) => ({
    ...promote("pending", "2026-12-10T19:19:00Z"),
    description: `dispatched sha=${sha}`,
  });
  const released = () => {
    sh(work, "tag", "v9.8.7", dev);
    sh(work, "push", "-q", "origin", "v9.8.7");
  };

  it.each([
    ["success", "success"],
    ["failure", "failure"],
  ])("once v<version> is tagged, a run that ends in %s", (end, state) => {
    tick({ statuses: [bed("success")] });
    const sha = relHead();
    released();
    tick({
      statuses: [bed("success"), pending(sha)],
      runs: [runFor(sha, end)],
      jobs: [{ name: "publish", conclusion: end }],
    });
    expect(posted).toMatchObject([{ state }]);
  });

  it("by the dispatched sha, when the rel branch has moved", () => {
    tick({ statuses: [bed("success")] });
    const sha = relHead();
    sh(work, "push", "-q", "-f", "origin", `${dev}:refs/heads/rel/9.8.7-dev.1`);
    tick({
      statuses: [bed("success"), pending(sha)],
      runs: [runFor(sha, "success")],
    });
    expect(posted).toMatchObject([{ state: "success" }]);
  });
});

describe("issue 2477: one candidate of a version at a time", () => {
  it("a refused dev.1 leaves dev.2 its own branch", () => {
    tick({ statuses: [bed("success")], dispatchFails: true });
    const first = relHead();
    const at = nextCandidate();
    const r = tick({
      statuses: [bed("success", "bed PASS for v9.8.7-dev.2")],
      bySha: {
        [dev]: [bed("success"), promote("failure", "2026-12-10T19:00:00Z")],
      },
    });
    expect(r.code).toBe("dispatched");
    expect(sh(work, "rev-parse", `${relHead("9.8.7-dev.2")}^`)).toBe(at);
    expect(relHead()).toBe(first);
  });

  it("a newer candidate waits while the older one's promote is running", () => {
    tick({ statuses: [bed("success")] });
    const sha = relHead();
    nextCandidate();
    const r = tick({
      statuses: [bed("success", "bed PASS for v9.8.7-dev.2")],
      bySha: {
        [dev]: [
          bed("success"),
          {
            ...promote("pending", "2026-12-10T19:19:00Z"),
            description: `dispatched sha=${sha}`,
          },
        ],
      },
      runs: [{ ...runFor(sha, ""), status: "in_progress" }],
    });
    expect(r.code).toBe("running");
    expect(dispatched).toEqual([]);
    expect(relHead("9.8.7-dev.2")).toBe("");
  });
});

describe("issue 2477: a failure that records no status", () => {
  it("alerts once, and again only after a good tick", () => {
    const world = { statuses: [bed("success")], fetchFails: true };
    tick(world);
    expect(alerts).toHaveLength(1);
    tick(world);
    expect(alerts).toHaveLength(0);
    tick({ statuses: [] });
    tick(world);
    expect(alerts).toHaveLength(1);
  });
});

describe("issue 2477: every page of a commit's statuses is read", () => {
  it("returns a status that is on page 2", () => {
    const js = `
      const m = await import("./scripts/train-promote.mjs");
      const gh = (...args) => {
        const pages = [[{ context: "a" }], [{ context: "release/bed" }]];
        const all = args.includes("--paginate") && args.includes("--slurp");
        return JSON.stringify(all ? pages : pages[0]);
      };
      console.log(JSON.stringify(m.allStatuses(gh, "o/p", "abc")));`;
    const out = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", js],
      { timeout: 90_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf8" },
    );
    expect(JSON.parse(out)).toEqual([
      { context: "a" },
      { context: "release/bed" },
    ]);
  });
});
