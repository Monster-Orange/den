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
const OLD = "gate-den";
const NEW = "gate";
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

const projects = (name: string) =>
  fs.writeFileSync(
    path.join(dir, "root", "config", "local", "workspaces.yml"),
    yaml.stringify({
      workspaces: {
        [name]: { services: {} },
        [NEIGHBOUR_WS]: { services: {} },
      },
    }),
  );

function context(workspace: string, name = STACK): StackContext {
  const stack: StackConfig = {
    name,
    repo: name,
    repoPath: path.join(dir, "repo"),
    files: ["docker-compose.yml"],
    routes: {},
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
const read = () => docker("exec", web(NEW), "cat", "/data/row");

beforeAll(() => {
  if (!can) return;
  dockerPull(DEFAULT_TRAEFIK_IMAGE);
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
          volumes: ["data:/data"],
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
  for (const name of [web(OLD), web(NEW), web(NEIGHBOUR_WS, NEIGHBOUR), EDGE])
    spawnSync("docker", ["rm", "-f", name], BOUND);
  for (const project of [
    `${STACK}-${OLD}`,
    `${STACK}-${NEW}`,
    `${NEIGHBOUR}-${NEIGHBOUR_WS}`,
  ]) {
    spawnSync("docker", ["network", "rm", `${project}_default`], BOUND);
    spawnSync("docker", ["volume", "rm", `${project}_data`], BOUND);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}, 300_000);

describe("a renamed project keeps its data, on real Docker (#3127)", () => {
  maybe(
    "reads the old row after up, restart, and down then up",
    () => {
      jest.spyOn(console, "log").mockImplementation(() => undefined);
      projects(OLD);
      const before = context(OLD);
      stackUp(before, before.stacks[STACK]);
      docker("exec", web(OLD), "sh", "-c", "echo row-1 > /data/row");
      const near = context(NEIGHBOUR_WS, NEIGHBOUR);
      stackUp(near, near.stacks[NEIGHBOUR]);

      projects(NEW);
      const ctx = context(NEW);
      const s = ctx.stacks[STACK];
      downOldProject(takeoverTarget(context(OLD), s), OLD);
      stackUp(ctx, s);
      expect(read()).toBe("row-1");
      stackRestart(ctx, s, {});
      expect(read()).toBe("row-1");
      stackDown(ctx, s);
      stackUp(ctx, s);
      expect(read()).toBe("row-1");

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
