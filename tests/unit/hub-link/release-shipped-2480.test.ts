import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import {
  reportShipped,
  type ShippedDeps,
} from "../../../src/hub-link/hub-release-shipped.js";
import {
  createResult,
  parseCreateArgs,
} from "../../../src/distribution/create.js";
import {
  keep,
  readSent,
  shippedRows,
} from "../../../src/hub-link/hub-shipped-record.js";

const TOKEN = "install-token-2480";
const START = Date.parse("2030-01-02T12:00:00Z");

interface Release {
  tag_name: string;
  published_at: string;
  draft?: boolean;
  prerelease?: boolean;
}
interface Repo {
  releases: Release[];
  commits: string[];
  prs: Record<string, { body: string; closes?: string[]; merged?: boolean }[]>;
}

let dir: string;
let server: http.Server;
let url: string;
let posts: { path: string; auth: string; body: Record<string, unknown> }[];
let answers: { status: number; body: Record<string, unknown> }[];
let ghArgs: string[][];
let logs: string[];
let now: number;
let repos: Record<string, Repo>;

const rel = (tag_name: string, day: number, extra = {}): Release => ({
  tag_name,
  published_at: `2030-01-0${day}T10:00:00Z`,
  ...extra,
});

const gh: ShippedDeps["gh"] = async (args) => {
  ghArgs.push(args);
  const ok = (v: unknown) => ({
    code: 0,
    stdout: JSON.stringify(v),
    stderr: "",
  });
  const all = args.join(" ");
  const name = Object.keys(repos).find((r) => {
    const [owner, repo] = r.split("/");
    return (
      all.includes(`repos/${r}/`) ||
      (all.includes(`owner=${owner}`) && all.includes(`name=${repo}`))
    );
  });
  if (!name) return { code: 1, stdout: "", stderr: "unknown" };
  const repo = repos[name];
  if (all.includes("/releases")) return ok(repo.releases);
  if (all.includes("/compare/"))
    return ok({ commits: repo.commits.map((sha) => ({ sha })) });
  if (all.includes("graphql")) {
    const out: Record<string, unknown> = {};
    for (const m of all.matchAll(/(c\d+): object\(oid: "([0-9a-f]+)"\)/g))
      out[m[1]] = {
        associatedPullRequests: {
          nodes: (repo.prs[m[2]] ?? []).map((p, i) => ({
            number: i + 1,
            merged: p.merged ?? true,
            body: p.body,
            closingIssuesReferences: {
              nodes: (p.closes ?? []).map((c) => {
                const [nameWithOwner, n] = c.split("#");
                return { number: Number(n), repository: { nameWithOwner } };
              }),
            },
          })),
        },
      };
    return ok({ data: { repository: out } });
  }
  return ok({ sha: "abcdef0123456789abcdef0123456789abcdef01" });
};

const ON = { features: { releases: true } };
const deps = (over: Partial<ShippedDeps> = {}): ShippedDeps => ({
  stateDir: dir,
  config: () => ON,
  lead: () => true,
  held: () => new Set(Object.keys(repos)),
  hub: async () => ({ url, token: TOKEN }),
  gh,
  now: () => now,
  log: (m) => logs.push(m),
  ...over,
});

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "shipped-2480-"));
  posts = [];
  answers = [];
  ghArgs = [];
  logs = [];
  now = START;
  const a = "a".repeat(40);
  const b = "b".repeat(40);
  repos = {
    "Monster-Orange/den": {
      releases: [rel("v1.2.0", 2), rel("v1.1.0", 1)],
      commits: [a, b],
      prs: {
        [a]: [
          { body: "Fixes #7\nRefs #8" },
          { body: "Closes o/other#3", merged: false },
        ],
        [b]: [
          { body: "x", closes: ["o/hub#9", "Monster-Orange/den#7"] },
          { body: "Fixes #11" },
        ],
      },
    },
  };
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      posts.push({
        path: req.url ?? "",
        auth: String(req.headers.authorization),
        body: JSON.parse(raw),
      });
      const a = answers.shift() ?? { status: 200, body: { already: false } };
      res.writeHead(a.status, { "content-type": "application/json" });
      res.end(JSON.stringify(a.body));
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise((ok) => server.close(ok));
  fs.rmSync(dir, { recursive: true, force: true });
});

const later = (minutes: number) => (now += minutes * 60_000);

describe("issue 2480 criterion 1: one POST with the exact fields", () => {
  it("reports the newest release and the issues its merged PRs closed", async () => {
    await reportShipped(deps());
    expect(posts).toHaveLength(1);
    expect(posts[0].path).toBe("/api/release-shipped");
    expect(posts[0].auth).toBe(`Bearer ${TOKEN}`);
    expect(posts[0].body).toEqual({
      product: "Den",
      version: "1.2.0",
      build: "abcdef0",
      date: "2030-01-02",
      closed_issues: [
        "Monster-Orange/den#11",
        "Monster-Orange/den#7",
        "o/hub#9",
      ],
    });
    expect(ghArgs.flat().join(" ")).toContain("compare/v1.1.0...v1.2.0");
  });

  it.each([
    ["a draft", { draft: true }],
    ["a prerelease", { prerelease: true }],
  ])("%s is not a release", async (_n, extra) => {
    repos["Monster-Orange/den"].releases.unshift(rel("v1.3.0", 3, extra));
    await reportShipped(deps());
    expect(posts.map((p) => p.body.version)).toEqual(["1.2.0"]);
  });

  it("a tag outside the pattern is not a release", async () => {
    repos["Monster-Orange/den"].releases.unshift(rel("kit-9", 3));
    await reportShipped(deps());
    expect(posts.map((p) => p.body.version)).toEqual(["1.2.0"]);
  });
});

describe("issue 2480 criterion 2: once per Hub and version", () => {
  it("sends nothing the second time, and the next version once", async () => {
    await reportShipped(deps());
    later(60);
    await reportShipped(deps());
    expect(posts).toHaveLength(1);
    repos["Monster-Orange/den"].releases.unshift(rel("v1.3.0", 3));
    later(60);
    await reportShipped(deps());
    expect(posts.map((p) => p.body.version)).toEqual(["1.2.0", "1.3.0"]);
  });

  it("treats already: true as done", async () => {
    answers = [{ status: 200, body: { already: true } }];
    await reportShipped(deps());
    later(24 * 60);
    await reportShipped(deps());
    expect(posts).toHaveLength(1);
    expect(shippedRows(dir, ON).checks).toEqual([]);
  });
});

describe("issue 2480 criterion 3: refusals and retries", () => {
  it("a 400 shows a Doctor row with the field and is not retried", async () => {
    answers = [{ status: 400, body: { error: "bad", field: "date" } }];
    await reportShipped(deps());
    later(24 * 60);
    await reportShipped(deps());
    expect(posts).toHaveLength(1);
    const [row] = shippedRows(dir, ON).checks;
    expect(row).toMatchObject({ id: "hub:release-shipped", status: "warn" });
    expect(row.detail).toContain("date");
    expect(row.detail).toContain("400");
  });

  it.each([401, 403])("a %s is not retried", async (status) => {
    answers = [{ status, body: {} }];
    await reportShipped(deps());
    later(48 * 60);
    await reportShipped(deps());
    expect(posts).toHaveLength(1);
    expect(shippedRows(dir, ON).checks).toHaveLength(1);
  });

  it("a 409 means the Hub already has it: sent, not retried, no Doctor row", async () => {
    answers = [{ status: 409, body: { error: "recorded" } }];
    await reportShipped(deps());
    later(48 * 60);
    await reportShipped(deps());
    expect(posts).toHaveLength(1);
    expect(shippedRows(dir, ON).checks).toEqual([]);
    expect(Object.values(readSent(dir)).map((s) => s.state)).toEqual(["sent"]);
  });

  it("a 403 row carries the scope reason code", async () => {
    answers = [{ status: 403, body: {} }];
    await reportShipped(deps());
    expect(Object.values(readSent(dir)).map((s) => s.why)).toEqual(["scope"]);
    expect(shippedRows(dir, ON).checks).toHaveLength(1);
  });

  it("a 5xx is retried with a growing wait", async () => {
    answers = [
      { status: 502, body: {} },
      { status: 502, body: {} },
    ];
    await reportShipped(deps());
    await reportShipped(deps());
    expect(posts).toHaveLength(1);
    later(11);
    await reportShipped(deps());
    expect(posts).toHaveLength(2);
    later(11);
    await reportShipped(deps());
    expect(posts).toHaveLength(2);
    later(30);
    await reportShipped(deps());
    expect(posts).toHaveLength(3);
  });

  it("a Hub without the route yet (404) is asked again a day later", async () => {
    answers = [{ status: 404, body: {} }];
    await reportShipped(deps());
    later(60);
    await reportShipped(deps());
    expect(posts).toHaveLength(1);
    later(24 * 60);
    await reportShipped(deps());
    expect(posts).toHaveLength(2);
  });
});

describe("issue 2480 criterion 4 and 5", () => {
  it("a Den that isn't the lead never calls", async () => {
    await reportShipped(deps({ lead: () => false }));
    expect(posts).toEqual([]);
    expect(ghArgs).toEqual([]);
  });

  it("a repo no project holds is not watched", async () => {
    await reportShipped(deps({ held: () => new Set() }));
    expect(posts).toEqual([]);
  });

  it("keeps the token out of logs, gh arguments and the state file", async () => {
    answers = [{ status: 400, body: { field: "date", error: TOKEN } }];
    await reportShipped(deps());
    const kept = fs
      .readdirSync(dir)
      .map((f) => fs.readFileSync(path.join(dir, f), "utf-8"));
    expect([...logs, ...ghArgs.flat(), ...kept].join("\n")).not.toContain(
      TOKEN,
    );
  });
});

describe("issue 2480: any watched product", () => {
  it("gives a configured second product its own call under its own name", async () => {
    repos["o/widget"] = {
      releases: [rel("widget-2.0.0", 4)],
      commits: [],
      prs: {},
    };
    const config = () => ({
      ...ON,
      release: {
        watch: [{ product: "Widget", repo: "o/widget", tags: "widget-*" }],
      },
    });
    await reportShipped(deps({ config }));
    expect(posts.map((p) => [p.body.product, p.body.version])).toEqual([
      ["Den", "1.2.0"],
      ["Widget", "widget-2.0.0"],
    ]);
  });
});

describe("issue 2480: Releases turned off", () => {
  it.each([[{}], [{ features: { releases: false } }]])(
    "with %j asks nothing and posts nothing",
    async (config) => {
      await reportShipped(deps({ config: () => config }));
      expect(posts).toEqual([]);
      expect(ghArgs).toEqual([]);
    },
  );

  it("shows no Doctor row, even for an earlier refusal", async () => {
    answers = [{ status: 400, body: { field: "date" } }];
    await reportShipped(deps());
    expect(shippedRows(dir, ON).checks).toHaveLength(1);
    expect(shippedRows(dir, {})).toEqual({ lines: [], checks: [] });
  });
});

describe("issue 2480: a bad release.watch", () => {
  it("is logged by its key", async () => {
    await reportShipped(
      deps({ config: () => ({ ...ON, release: { watch: "Widget" } }) }),
    );
    expect(posts).toEqual([]);
    expect(logs.join("\n")).toContain("release.watch");
  });
});

describe("issue 2480: Doctor's Hub rows", () => {
  const HUB = "https://hub.example.test";
  const before = { root: process.env.DEN_ROOT, home: process.env.ACME_HOME };

  afterEach(() => {
    for (const [k, v] of [
      ["DEN_ROOT", before.root],
      ["ACME_HOME", before.home],
    ] as const)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    jest.resetModules();
  });

  it("carry a refused release for the connected Hub, as a check and a line", async () => {
    const dist = path.join(dir, "d");
    await createResult(
      parseCreateArgs(["acme", dist, "--hub", HUB], dir),
      dir,
      "0.0.0",
      { startPort: 41000, inUse: async () => false },
    );
    fs.appendFileSync(
      path.join(dist, "config", "acme.yml"),
      "\nfeatures:\n  releases: true\n",
    );
    process.env.DEN_ROOT = dist;
    process.env.ACME_HOME = dir;
    keep(dir, "widget@1.2.0", {
      product: "widget",
      version: "1.2.0",
      hub: HUB,
      state: "refused",
      status: 400,
      field: "date",
      attempts: 1,
    });
    jest.resetModules();
    const { hubAddressRows } =
      await import("../../../src/hub-link/hub-default.js");
    const rows = await hubAddressRows({
      configured: true,
      connected: true,
      url: HUB,
      state: "connected",
    });
    expect(rows.checks).toContainEqual(
      expect.objectContaining({ id: "hub:release-shipped", status: "warn" }),
    );
    expect(rows.lines.join("\n")).toContain("1.2.0");
  });
});
