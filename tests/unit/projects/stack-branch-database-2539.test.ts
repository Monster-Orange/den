import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const mockSpawnSync = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
}));

import {
  checkStackBeforeRestart,
  stackRestart,
  stackRestartService,
  stackUp,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import { readStacks } from "../../../src/projects/stacks/config.js";
import { product } from "../../../src/shared/product.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import * as takeover from "../../../src/projects/stacks/takeover.js";

const DATABASE = {
  service: "db",
  stamp: ["psql", "-Atc", "select version_num from alembic_version"],
  known: { service: "app", run: ["list-revisions", "--all"] },
  heads: { service: "app", run: ["list-revisions", "--heads"] },
};

let tmp: string;
let ctx: StackContext;
let s: StackConfig;
let said: string[];
let world: {
  branch: string;
  stamp: string;
  stampCode: number;
  stampFails: number;
  known: string;
  heads: string;
  db: "running" | "stopped" | "none";
  volumes: Record<string, object>;
};

const calls = (): string[] =>
  mockSpawnSync.mock.calls.map((c) => (c[1] as string[]).join(" "));
const has = (re: RegExp) => calls().some((c) => re.test(c));
const appStarted = () => has(/ up -d .*--remove-orphans/);
const up = () => stackUp(ctx, s, { onLine: (l: string) => said.push(l) });
const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return undefined;
};

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-2539-"));
  fs.mkdirSync(path.join(tmp, "repo"));
  fs.mkdirSync(path.join(tmp, "state", "dynamic"), { recursive: true });
  said = [];
  world = {
    branch: "main",
    stamp: "a1\n",
    stampCode: 0,
    stampFails: 0,
    known: "a0\na1\n",
    heads: "a1\n",
    db: "running",
    volumes: { data: {} },
  };
  s = {
    name: "shop",
    repo: "shop",
    repoPath: path.join(tmp, "repo"),
    files: ["docker-compose.yml"],
    routes: {},
    generate: [],
    uses: [],
    env: {},
    profiles: [],
    database: DATABASE,
  };
  ctx = {
    edge: {
      org: "acme",
      domain: "acme.localhost",
      aliases: [],
      stateDir: path.join(tmp, "state"),
      routes: {},
      workspaces: [],
      ports: null,
      tls: { strategy: "mkcert", ca: null },
    } as unknown as EdgeConfig,
    stacks: { shop: s },
    workspace: "main",
  };
  const ok = (stdout = "") => ({ status: 0, stdout, stderr: "" });
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation((...a: unknown[]) => {
    const cmd = a[0] as string;
    const args = a[1] as string[];
    const line = args.join(" ");
    if (cmd === "git")
      return args.includes("symbolic-ref")
        ? ok("origin/main\n")
        : ok(`${world.branch}\n`);
    if (args.includes("config"))
      return ok(
        JSON.stringify({
          name: "shop-main",
          services: { app: {}, db: {} },
          volumes: world.volumes,
        }),
      );
    if (args[0] === "inspect" && line.includes("shop-main-db-1"))
      return world.db === "none"
        ? { status: 1, stdout: "", stderr: "no such object" }
        : ok(`${world.db === "running"}\n`);
    if (args.includes("exec")) {
      const status = world.stampFails-- > 0 ? 2 : world.stampCode;
      return { status, stdout: world.stamp, stderr: "" };
    }
    if (args.includes("run"))
      return ok(line.includes("--heads") ? world.heads : world.known);
    return ok();
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("issue 2539: the database is checked before the app starts", () => {
  it("stops the default branch when the stamp is one it doesn't know", () => {
    world.stamp = "b7\n";
    expect(codeOf(up)).toBe("db_stamp_unknown");
    expect(appStarted()).toBe(false);
  });

  it("stops the second branch that made the same table under another revision", () => {
    world.branch = "feature/two";
    world.stamp = "one_rev\n";
    world.known = "a0\na1\ntwo_rev\n";
    world.heads = "two_rev\n";
    expect(codeOf(up)).toBe("db_stamp_unknown");
    expect(appStarted()).toBe(false);
  });

  it("warns and starts a branch with new migrations over a known stamp", () => {
    world.branch = "feature/one";
    world.known = "a0\na1\nb2\n";
    world.heads = "b2\n";
    up();
    expect(appStarted()).toBe(true);
    expect(said.filter((l) => l.includes("feature/one"))).toHaveLength(1);
  });

  it("says nothing on a branch with no new migrations", () => {
    world.branch = "feature/css";
    up();
    expect(appStarted()).toBe(true);
    expect(said).toEqual([]);
  });

  it("says nothing about new migrations on the default branch", () => {
    world.known = "a0\na1\nb2\n";
    world.heads = "b2\n";
    up();
    expect(appStarted()).toBe(true);
    expect(said).toEqual([]);
  });

  it("asks a database it just started for the stamp again", () => {
    world.db = "stopped";
    world.stampFails = 1;
    up();
    expect(appStarted()).toBe(true);
  });

  it("starts a fresh database without listing revisions", () => {
    world.stamp = "";
    up();
    expect(appStarted()).toBe(true);
    expect(has(/ run /)).toBe(false);
  });

  it("stops when the stamp can't be read, or the revisions can't be listed", () => {
    world.stampCode = 2;
    expect(codeOf(up)).toBe("db_stamp_unreadable");
    world.stampCode = 0;
    world.known = "";
    expect(codeOf(up)).toBe("db_revisions_unreadable");
    expect(appStarted()).toBe(false);
  });

  it("lists revisions in a one-off container that can't run the entrypoint", () => {
    up();
    const runs = calls().filter((c) => / run /.test(c));
    expect(runs.length).toBeGreaterThan(0);
    for (const c of runs) {
      expect(c.split(" ")).toEqual(
        expect.arrayContaining(
          "run --rm --no-deps -T --entrypoint list-revisions app".split(" "),
        ),
      );
      expect(c).toMatch(/ app --(all|heads)$/);
    }
  });

  it("leaves a running database alone when it stops the start", () => {
    world.stamp = "b7\n";
    codeOf(up);
    expect(has(/ (stop|rm|down|restart)( |$)/)).toBe(false);
    expect(has(/ up /)).toBe(false);
    expect(has(/ -v( |$)|--volumes/)).toBe(false);
  });

  it.each<["none" | "stopped", RegExp]>([
    ["none", / rm -f -s db$/],
    ["stopped", / stop db$/],
  ])("puts back a database it started itself (%s)", (was, undo) => {
    world.db = was;
    world.stamp = "b7\n";
    codeOf(up);
    expect(has(/ up -d --wait --no-deps --no-recreate db$/)).toBe(true);
    expect(has(undo)).toBe(true);
    expect(has(/ -v( |$)|--volumes/)).toBe(false);
  });

  it("with no database set, says so once on a branch of a stack with volumes", () => {
    delete s.database;
    up();
    expect(said).toEqual([]);
    world.branch = "feature/x";
    up();
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("compose.database");
    expect(has(/ exec /)).toBe(false);
    world.volumes = {};
    up();
    expect(said).toHaveLength(1);
  });

  it("checks a restart before anything is taken down or restarted", () => {
    world.stamp = "b7\n";
    expect(codeOf(() => checkStackBeforeRestart(ctx, s))).toBe(
      "db_stamp_unknown",
    );
    expect(codeOf(() => stackRestartService(ctx, s, "app"))).toBe(
      "db_stamp_unknown",
    );
    expect(codeOf(() => stackRestart(ctx, s, {}))).toBe("db_stamp_unknown");
    expect(has(/ (down|restart)( |$)/)).toBe(false);
  });

  it("checks a service restart even when the next up would change volumes", () => {
    world.stamp = "b7\n";
    jest
      .spyOn(takeover, "planTakeover")
      .mockReturnValue({ volumes: {}, changed: true, lines: [] });
    expect(codeOf(() => stackRestartService(ctx, s, "app"))).toBe(
      "db_stamp_unknown",
    );
    expect(has(/ restart( |$)/)).toBe(false);
  });

  it("says how to start a stack a full restart left stopped", () => {
    world.stamp = "b7\n";
    jest
      .spyOn(takeover, "planTakeover")
      .mockReturnValue({ volumes: {}, changed: true, lines: [] });
    let refused: { code?: string; message?: string } = {};
    try {
      stackRestart(ctx, s, {});
    } catch (e) {
      refused = e as typeof refused;
    }
    expect(refused.code).toBe("db_stamp_unknown");
    expect(refused.message).toContain(`${product().cli} stack up shop`);
    expect(has(/ down( |$)/)).toBe(true);
    expect(has(/--remove-orphans/)).toBe(false);
  });

  it("runs no docker command for a restart of another Den's stack", () => {
    const claims = path.join(tmp, "state", "claims");
    fs.mkdirSync(claims);
    fs.writeFileSync(
      path.join(claims, "shop.json"),
      JSON.stringify({ id: "another", name: "other", root: "/other" }),
    );
    world.db = "stopped";
    expect(codeOf(() => stackRestart(ctx, s, {}))).toBe(
      "stack_claim.stack_taken",
    );
    expect(mockSpawnSync.mock.calls.filter((c) => c[0] !== "git")).toEqual([]);
  });

  it("restarts the database service itself without a check", () => {
    world.stamp = "b7\n";
    stackRestartService(ctx, s, "db");
    expect(has(/ restart db$/)).toBe(true);
    expect(has(/ exec /)).toBe(false);
  });

  it("reads compose.database from the config", () => {
    const root = path.join(tmp, "dist");
    const file = path.join(root, product().configFile);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `stacks:\n  shop:\n    repo: shop\n    database: ${JSON.stringify(DATABASE)}\n`,
    );
    expect(readStacks(root, { manifests: false }).shop.database).toEqual(
      DATABASE,
    );
    fs.writeFileSync(
      file,
      "stacks:\n  shop:\n    repo: shop\n    database:\n      service: db\n",
    );
    expect(() => readStacks(root, { manifests: false })).toThrow();
  });
});
