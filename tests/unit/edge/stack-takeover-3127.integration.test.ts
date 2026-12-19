import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import { DEFAULT_TRAEFIK_IMAGE } from "../../../src/edge/config.js";
import { edgeNames } from "../../../src/edge/render.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import {
  stackDown,
  stackRestart,
  stackUp,
  takeoverTarget,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import { downOldProject } from "../../../src/projects/stacks/takeover.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";
import { dockerOk, dockerPull } from "./helpers/docker-edge.js";

const tag = `${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
const ORG = `den-test-3127-${tag}`;
const STACK = `t3127-${tag}`;
const EDGE = edgeNames(ORG).container;
const OLD = "shop-old";
const NEW = "shop-new";
const POSTGRES = "postgres:16";
const VOLUME = `${STACK}-${OLD}_data`;
const NEIGHBOUR = `${STACK}-nb`;
const NEIGHBOUR_WS = "near";
const can = dockerOk();
const BOUND = { timeout: 90_000, killSignal: "SIGKILL" } as const;
const maybe = can ? it : it.skip;
const saved = { home: process.env.DEN_HOME, root: process.env.DEN_ROOT };
let dir = "";

function docker(...args: string[]): string {
  const r = spawnSync("docker", args, {
    encoding: "utf-8",
    timeout: 90_000,
    killSignal: "SIGKILL",
  });
  if (r.status !== 0) throw new Error(`docker ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

const projects = (...names: string[]) =>
  fs.writeFileSync(
    path.join(dir, "root", "config", "local", "workspaces.yml"),
    yaml.stringify({
      workspaces: Object.fromEntries(names.map((n) => [n, { services: {} }])),
    }),
  );

function context(workspace: string, name = STACK): StackContext {
  const stack: StackConfig = {
    name,
    repo: name,
    repoPath: path.join(dir, "repo"),
    files: ["docker-compose.yml"],
    routes: name === STACK ? { app: "web:80" } : {},
    generate: [],
    uses: [],
    env: {},
    profiles: [],
  };
  return {
    edge: {
      org: ORG,
      domain: "t3127.localhost",
      aliases: [],
      stateDir: path.join(dir, "edge"),
      routes: {},
      workspaces: [],
      ports: null,
      networks: [],
      dockerLabels: null,
      tls: { strategy: "none" },
    } as unknown as EdgeConfig,
    stacks: { [name]: stack },
    workspace,
  };
}

const web = (workspace: string, stack = STACK) => `${stack}-${workspace}-web-1`;
const db = (workspace: string, stack = STACK) => `${stack}-${workspace}-db-1`;
const sql = (workspace: string, query: string) => {
  docker(
    "exec",
    db(workspace),
    "sh",
    "-c",
    "until pg_isready -q -h 127.0.0.1 -U postgres; do sleep 1; done",
  );
  return docker(
    "exec",
    db(workspace),
    "psql",
    "-U",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-tA",
    "-c",
    query,
  );
};
const ROWS = ["1|alpha", "2|beta", "3|gamma"].join("\n");
const readRows = (workspace: string, when: string) => {
  const rows = sql(workspace, "select id, note from kept order by id");
  process.stdout.write(`[3127] rows in ${workspace}, ${when}:\n${rows}\n`);
  return rows;
};

beforeAll(() => {
  if (!can) return;
  dockerPull(DEFAULT_TRAEFIK_IMAGE);
  dockerPull(POSTGRES);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3127-"));
  fs.mkdirSync(path.join(dir, "root", "config", "local"), { recursive: true });
  fs.mkdirSync(path.join(dir, "edge", "dynamic"), { recursive: true });
  fs.mkdirSync(path.join(dir, "repo"));
  fs.writeFileSync(path.join(dir, "root", "den.yml"), "{}\n");
  fs.writeFileSync(
    path.join(dir, "root", "config", "den.yml"),
    yaml.stringify({
      stacks: { [STACK]: { repo: STACK }, [NEIGHBOUR]: { repo: NEIGHBOUR } },
    }),
  );
  fs.writeFileSync(
    path.join(dir, "repo", "docker-compose.yml"),
    yaml.stringify({
      services: {
        web: {
          image: DEFAULT_TRAEFIK_IMAGE,
          entrypoint: ["sleep", "3600"],
        },
        db: {
          image: POSTGRES,
          environment: { POSTGRES_HOST_AUTH_METHOD: "trust" },
          volumes: ["data:/var/lib/postgresql/data"],
        },
      },
      volumes: { data: {} },
    }),
  );
  process.env.DEN_HOME = path.join(dir, "home");
  process.env.DEN_ROOT = path.join(dir, "root");
  docker(
    "run",
    "-d",
    "--name",
    EDGE,
    "--entrypoint",
    "sleep",
    DEFAULT_TRAEFIK_IMAGE,
    "3600",
  );
}, 300_000);

afterAll(() => {
  jest.restoreAllMocks();
  for (const [key, value] of [
    ["DEN_HOME", saved.home],
    ["DEN_ROOT", saved.root],
  ] as const)
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  if (!can) return;
  for (const name of [
    web(OLD),
    web(NEW),
    web(NEIGHBOUR_WS, NEIGHBOUR),
    db(OLD),
    db(NEW),
    db(NEIGHBOUR_WS, NEIGHBOUR),
    EDGE,
  ])
    spawnSync("docker", ["rm", "-f", name], { ...BOUND, timeout: 90_000 });
  for (const project of [
    `${STACK}-${OLD}`,
    `${STACK}-${NEW}`,
    `${NEIGHBOUR}-${NEIGHBOUR_WS}`,
  ]) {
    spawnSync("docker", ["network", "rm", `${project}_default`], {
      ...BOUND,
      timeout: 90_000,
    });
    spawnSync("docker", ["volume", "rm", `${project}_data`], {
      ...BOUND,
      timeout: 90_000,
    });
  }
  fs.rmSync(dir, { recursive: true, force: true });
}, 300_000);

describe("a renamed project keeps its data, on real Docker (#3127)", () => {
  maybe(
    "reads the old database rows after up, restart, and down then up",
    () => {
      jest.spyOn(console, "log").mockImplementation(() => undefined);
      projects(OLD);
      const before = context(OLD);
      stackUp(before, before.stacks[STACK]);
      sql(OLD, "create table kept (id int primary key, note text)");
      sql(OLD, "insert into kept values (1,'alpha'),(2,'beta'),(3,'gamma')");
      expect(readRows(OLD, "before the rename")).toBe(ROWS);
      const near = context(NEIGHBOUR_WS, NEIGHBOUR);
      stackUp(near, near.stacks[NEIGHBOUR]);

      projects(NEW);
      const ctx = context(NEW);
      const s = ctx.stacks[STACK];
      let refused: { code?: string; message?: string } = {};
      try {
        stackUp(ctx, s);
      } catch (e) {
        refused = e as typeof refused;
      }
      expect(refused.code).toBe("stack_takeover.route_held");
      expect(refused.message).toContain(`stack down ${STACK} -w ${OLD}`);
      expect(
        docker("ps", "-a", "-q", "--filter", `name=${STACK}-${NEW}-`),
      ).toBe("");
      expect(readRows(OLD, "after the refused up")).toBe(ROWS);

      downOldProject(takeoverTarget(context(OLD), s), OLD);
      stackUp(ctx, s);
      expect(readRows(NEW, "after down of the old name and up")).toBe(ROWS);
      stackRestart(ctx, s, {});
      expect(readRows(NEW, "after restart")).toBe(ROWS);
      stackDown(ctx, s);
      stackUp(ctx, s);
      expect(readRows(NEW, "after down and up")).toBe(ROWS);

      expect(
        docker(
          "inspect",
          "-f",
          "{{.State.Running}}",
          web(NEIGHBOUR_WS, NEIGHBOUR),
        ),
      ).toBe("true");
      expect(
        docker("volume", "ls", "-q", "--filter", `name=${STACK}-`)
          .split("\n")
          .sort(),
      ).toEqual([VOLUME, `${NEIGHBOUR}-${NEIGHBOUR_WS}_data`].sort());
    },
    300_000,
  );
});

const forget = () =>
  fs.rmSync(path.join(dir, "home", "stack-projects-seen.json"), {
    force: true,
  });

function reset(): void {
  for (const ws of [OLD, NEW])
    for (const name of [web(ws), db(ws)])
      spawnSync("docker", ["rm", "-f", name], BOUND);
  for (const ws of [OLD, NEW]) {
    spawnSync("docker", ["network", "rm", `${STACK}-${ws}_default`], BOUND);
    spawnSync("docker", ["volume", "rm", `${STACK}-${ws}_data`], BOUND);
  }
  fs.rmSync(path.join(dir, "home"), { recursive: true, force: true });
  fs.rmSync(path.join(dir, "edge"), { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "edge", "dynamic"), { recursive: true });
}

function fill(): void {
  sql(OLD, "create table kept (id int primary key, note text)");
  sql(OLD, "insert into kept values (1,'alpha'),(2,'beta'),(3,'gamma')");
}

const made = () =>
  [
    docker("ps", "-a", "-q", "--filter", `name=${STACK}-${NEW}-`),
    docker("volume", "ls", "-q", "--filter", `name=${STACK}-${NEW}_`),
  ].join("");

const kept = () => docker("volume", "ls", "-q", "--filter", `name=${VOLUME}`);

const up = (workspace: string, useVolumesOf?: string) => {
  const ctx = context(workspace);
  stackUp(ctx, ctx.stacks[STACK], { useVolumesOf });
};

function refusal(fn: () => unknown): { code?: string; message: string } {
  try {
    fn();
  } catch (e) {
    const { code, message } = e as Error & { code?: string };
    process.stdout.write(`[3258] refused: ${message}\n`);
    return { code, message };
  }
  return { message: "" };
}

const command = (of: string) =>
  `stack up ${STACK} -w ${NEW} --use-volumes-of ${of}`;

describe("a deleted project's data is not handed on, on real Docker (#3258)", () => {
  maybe(
    "refuses a project that was listed beside the deleted one, before and after its down",
    () => {
      jest.spyOn(console, "log").mockImplementation(() => undefined);
      reset();
      projects(OLD, NEW);
      up(OLD);
      fill();
      expect(readRows(OLD, "A, before it is deleted")).toBe(ROWS);

      projects(NEW);
      expect(refusal(() => up(NEW)).code).toBe("stack_takeover.route_held");
      expect(made()).toBe("");
      expect(readRows(OLD, "A, after B was refused")).toBe(ROWS);

      downOldProject(
        takeoverTarget(context(OLD), context(OLD).stacks[STACK]),
        OLD,
      );
      const asked = refusal(() => up(NEW));
      expect(asked.code).toBe("stack_takeover.choice_needed");
      expect(asked.message).toContain(command(OLD));
      expect(asked.message).toContain(command(NEW));
      expect(made()).toBe("");
      expect(kept()).toBe(VOLUME);

      up(NEW, NEW);
      expect(sql(NEW, "select to_regclass('kept') is null")).toBe("t");
      process.stdout.write("[3258] B on new data: no table, A's volume kept\n");
      expect(kept()).toBe(VOLUME);
      up(NEW, OLD);
      expect(readRows(NEW, "B, told to use A's data")).toBe(ROWS);
    },
    300_000,
  );

  maybe(
    "asks once about a rename it has no record of, and not again after a takeover",
    () => {
      jest.spyOn(console, "log").mockImplementation(() => undefined);
      reset();
      projects(OLD);
      up(OLD);
      fill();
      expect(readRows(OLD, "before the rename on an older Den")).toBe(ROWS);

      projects(NEW);
      downOldProject(
        takeoverTarget(context(OLD), context(OLD).stacks[STACK]),
        OLD,
      );
      forget();
      const asked = refusal(() => up(NEW));
      expect(asked.code).toBe("stack_takeover.choice_needed");
      expect(asked.message).toContain(command(OLD));
      expect(asked.message).toContain(command(NEW));
      expect(made()).toBe("");

      up(NEW, OLD);
      expect(readRows(NEW, "renamed, told to use the old data")).toBe(ROWS);
      stackDown(context(NEW), context(NEW).stacks[STACK]);
      up(NEW);
      expect(readRows(NEW, "next plain up")).toBe(ROWS);
      stackDown(context(NEW), context(NEW).stacks[STACK]);
      forget();
      up(NEW);
      expect(readRows(NEW, "already taken over, no record")).toBe(ROWS);
    },
    300_000,
  );
});
