import {
  describe,
  it,
  expect,
  jest,
  beforeEach,
  afterEach,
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
  refreshStackRoutes,
  rejoinEdgeNetworks,
  stackDown,
  stackOwner,
  stackRestartService,
  stackRoutesHealth,
  stackUp,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import type {
  ResolvedProject,
  StackConfig,
} from "../../../src/projects/stacks/types.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

let tmp: string;
let ctx: StackContext;
let s: StackConfig;
let rows: string[][];
let edgeNets: string;
let configFails: boolean;
let upErr: string;

const EDGE = "acme-edge";

const resolved: ResolvedProject = {
  name: "tools-hub",
  services: { hub: { networks: { ai: null } } },
  networks: { ai: { name: "tools-hub_ai" } },
} as unknown as ResolvedProject;

const calls = () => mockSpawnSync.mock.calls.map((c) => c[1] as string[]);
const composeVerbs = () =>
  calls()
    .filter((a) => a[0] === "compose")
    .map((a) => a.find((x) => ["up", "down", "restart"].includes(x)))
    .filter(Boolean);
const disconnects = () =>
  calls()
    .filter((a) => a[0] === "network" && a[1] === "disconnect")
    .map((a) => `${a[2]} ${a[3]}`);
const indexOf = (pred: (a: string[]) => boolean) => calls().findIndex(pred);

const routesFile = () =>
  path.join(tmp, "state", "dynamic", "stack-tools-hub.yml");
const override = () =>
  path.join(tmp, "state", "stacks", "tools-hub", "override.yml");

beforeEach(() => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-stack-2170-")),
  );
  fs.mkdirSync(path.join(tmp, "repo"));
  fs.mkdirSync(path.join(tmp, "state", "dynamic"), { recursive: true });
  s = {
    name: "tools",
    repo: "stand-in",
    repoPath: path.join(tmp, "repo"),
    files: ["docker-compose.yml"],
    routes: { app: "hub:8080" },
    generate: [],
    uses: [],
    env: {},
    profiles: [],
  };
  ctx = {
    edge: {
      org: "acme",
      domain: "new.example.test",
      aliases: [],
      stateDir: path.join(tmp, "state"),
      routes: {},
      workspaces: [],
      ports: null,
      tls: { strategy: "mkcert", ca: null },
    } as unknown as EdgeConfig,
    stacks: { tools: s },
    workspace: "hub",
    denWorkspace: "north",
  };
  rows = [];
  edgeNets = "bridge tools-hub_ai tools-hub_old other-x_default";
  configFails = false;
  upErr = "";
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation((...a: unknown[]) => {
    const args = a[1] as string[];
    if (args[0] === "ps") {
      if (args.includes("-q"))
        return { status: 0, stdout: "abc123", stderr: "" };
      return {
        status: 0,
        stdout: rows.map((r) => r.join("\t")).join("\n"),
        stderr: "",
      };
    }
    if (args[0] === "inspect" && args.includes(EDGE))
      return { status: 0, stdout: edgeNets, stderr: "" };
    if (args.includes("config"))
      return configFails
        ? { status: 1, stdout: "", stderr: "bad compose file" }
        : { status: 0, stdout: JSON.stringify(resolved), stderr: "" };
    if (args[0] === "compose" && args.includes("up") && upErr)
      return { status: 1, stdout: "", stderr: upErr };
    return { status: 0, stdout: "", stderr: "" };
  });
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const fromOtherCheckout = (): string[] => [
  "tools-hub-hub-1",
  "0123456789abcdef",
  `/dev/checkout/docker-compose.yml,${override()}`,
  "/dev/checkout",
];

describe("issue 2173: the same stack, started from the other checkout", () => {
  it("stack down stops it, keeping volumes", () => {
    rows = [fromOtherCheckout()];
    stackDown(ctx, s);
    expect(composeVerbs()).toEqual(["down"]);
    const down = calls().find((a) => a[0] === "compose" && a.includes("down"))!;
    expect(down).toContain("--remove-orphans");
    expect(down).not.toContain("-v");
    expect(down).not.toContain("--volumes");
  });

  it("stack up refuses and gives the next step: stack down, then up", () => {
    rows = [fromOtherCheckout()];
    let msg = "";
    try {
      stackUp(ctx, s);
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain("/dev/checkout");
    expect(msg).toMatch(/stack down tools -w north/);
    expect(msg).toMatch(/volumes/);
    expect(msg).not.toMatch(/didn't start/);
    expect(composeVerbs()).toEqual([]);
  });

  it("stack restart refuses with the same next step", () => {
    rows = [fromOtherCheckout()];
    expect(() => stackRestartService(ctx, s, "hub")).toThrow(
      /stack down tools -w north/,
    );
    expect(composeVerbs()).toEqual([]);
  });

  it("a container with another mark and no override of ours is still refused", () => {
    rows = [["tools-hub-hub-1", "0123456789abcdef", "/x/compose.yml", "/x"]];
    expect(() => stackDown(ctx, s)).toThrow(/didn't start/);
    expect(composeVerbs()).toEqual([]);
  });

  it("our own mark still just acts", () => {
    rows = [["tools-hub-hub-1", stackOwner(ctx, s), "", ""]];
    stackRestartService(ctx, s, "hub");
    expect(composeVerbs()).toEqual(["restart"]);
  });
});

describe("issue 2174: stack up detaches the edge from the project's networks first", () => {
  it("disconnects the edge from every network of this project before compose up, and rejoins after", () => {
    stackUp(ctx, s);
    expect(disconnects().sort()).toEqual([
      `tools-hub_ai ${EDGE}`,
      `tools-hub_old ${EDGE}`,
    ]);
    const up = indexOf((a) => a[0] === "compose" && a.includes("up"));
    const lastOff = Math.max(
      ...calls()
        .map((a, i) => (a[0] === "network" && a[1] === "disconnect" ? i : -1))
        .filter((i) => i >= 0),
    );
    const rejoin = indexOf(
      (a) => a[0] === "network" && a[1] === "connect" && a[3] === EDGE,
    );
    expect(lastOff).toBeLessThan(up);
    expect(rejoin).toBeGreaterThan(up);
  });

  it("a network another container still holds: the error names it and gives the next step", () => {
    upErr =
      'Error response from daemon: error while removing network: network tools-hub_ai has active endpoints (name:"stray-1" id:"9f9f")';
    let msg = "";
    try {
      stackUp(ctx, s);
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain("tools-hub_ai");
    expect(msg).toContain("stray-1");
    expect(msg).toMatch(/docker network disconnect tools-hub_ai stray-1/);
    expect(msg).toMatch(/stack up tools -w north/);
  });
});

describe("issue 2170: routes follow the edge domain, and health means the routed URL answers", () => {
  it("stack down detaches the edge from the project's networks, even when compose config fails", () => {
    configFails = true;
    try {
      stackDown(ctx, s);
    } catch {
      /* compose down itself may fail here */
    }
    expect(disconnects().sort()).toEqual([
      `tools-hub_ai ${EDGE}`,
      `tools-hub_old ${EDGE}`,
    ]);
  });

  it("an edge up re-renders a running stack's routes for a new domain", () => {
    fs.writeFileSync(
      routesFile(),
      "http:\n  routers:\n    x:\n      rule: Host(`app.tools.old.example.test`)\n",
    );
    rejoinEdgeNetworks([ctx], () => undefined);
    const now = fs.readFileSync(routesFile(), "utf-8");
    expect(now).toContain("app.tools.new.example.test");
    expect(now).not.toContain("old.example.test");
  });

  it("an up on a healthy stack re-renders its routes and says so", () => {
    fs.writeFileSync(routesFile(), "stale\n");
    expect(refreshStackRoutes(ctx, s)).toBe(true);
    expect(fs.readFileSync(routesFile(), "utf-8")).toContain(
      "app.tools.new.example.test",
    );
    expect(refreshStackRoutes(ctx, s)).toBe(false);
  });

  it("a stack that is not up gets no routes file", () => {
    expect(refreshStackRoutes(ctx, s)).toBe(false);
    expect(fs.existsSync(routesFile())).toBe(false);
  });

  it("health: the containers run but the routed URL gets the edge's no-route 404, so it is not healthy, and says what to run", async () => {
    const seen: string[] = [];
    const h = await stackRoutesHealth(ctx, s, undefined, async (url) => {
      seen.push(url);
      return { ok: false, status: 404, error: "no route (edge 404)" };
    });
    expect(seen).toEqual(["https://app.tools.new.example.test"]);
    expect(h.ok).toBe(false);
    expect(h.detail).toContain("https://app.tools.new.example.test");
    expect(h.detail).toMatch(/stack up tools -w north/);
  });

  it("health: the routed URL answers", async () => {
    const h = await stackRoutesHealth(ctx, s, undefined, async () => ({
      ok: true,
      status: 200,
    }));
    expect(h.ok).toBe(true);
  });

  it("health: only the routes to the service asked about", async () => {
    const seen: string[] = [];
    await stackRoutesHealth(
      { ...ctx, stacks: { tools: { ...s, routes: { app: "hub:8080", db: "pg:5432" } } } },
      { ...s, routes: { app: "hub:8080", db: "pg:5432" } },
      "pg",
      async (url) => {
        seen.push(url);
        return { ok: true, status: 200 };
      },
    );
    expect(seen).toEqual(["https://db.tools.new.example.test"]);
  });
});
