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
import { ADOPTED_FILE } from "../../../src/edge/adopted-guard.js";
import type { StackServer } from "../../../src/edge/server-routes.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import {
  claimStack,
  releaseClaim,
  releaseStackByName,
  thisDen,
} from "../../../src/projects/stacks/claims.js";
import { writeStackRoutes } from "../../../src/projects/stacks/route-write.js";
import { stackDown, stackUp } from "../../../src/projects/stacks/runtime.js";
import { downBeforeUnrouting } from "../../../src/projects/stacks/stop-order.js";
import type {
  ResolvedProject,
  StackConfig,
} from "../../../src/projects/stacks/types.js";
import { getProfile } from "../../../src/shared/paths.js";
import { envName } from "../../../src/shared/profile.js";

jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: () => ({ status: 0, stdout: "", stderr: "" }),
}));

const homeKey = envName(getProfile(), "HOME");
const savedHome = process.env[homeKey];

let dir = "";
let edge: EdgeConfig;
let stack: StackConfig;
const resolved: ResolvedProject = {
  name: "webapp-main",
  services: { frontend: {} },
};
const server = (): StackServer => ({
  container: "den-edge",
  pending: new Map(),
  flush: async () => [],
  holders: async () => [],
  remove: async () => [],
});

const tree = (at: string): Record<string, string> =>
  Object.fromEntries(
    fs
      .readdirSync(at, { recursive: true, encoding: "utf8" })
      .filter(
        (f) =>
          !f.startsWith("stacks/") && fs.statSync(path.join(at, f)).isFile(),
      )
      .sort()
      .map((f) => [f, fs.readFileSync(path.join(at, f), "utf8")]),
  );

const put = (file: string, text: string) => {
  const at = path.join(edge.stateDir, file);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, text);
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sas-"));
  process.env[homeKey] = path.join(dir, "home");
  edge = {
    org: "acme",
    domain: "acme.localhost",
    aliases: [],
    stateDir: path.join(dir, "edge"),
    networks: [],
  } as unknown as EdgeConfig;
  stack = {
    name: "webapp",
    repo: "webapp",
    repoPath: path.join(dir, "repo"),
    files: [],
    routes: { app: "frontend:3000" },
    generate: [],
    uses: [],
    env: {},
    profiles: [],
  };
  put(ADOPTED_FILE, JSON.stringify({ api: 1 }));
  put("dynamic/stack-webapp-main.yml", "x");
  put("rejected/stack-webapp-main.yml", "y");
});

afterEach(() => {
  if (savedHome === undefined) delete process.env[homeKey];
  else process.env[homeKey] = savedHome;
  fs.rmSync(dir, { recursive: true, force: true });
});

const context = (via?: StackServer) =>
  ({
    edge,
    workspace: "main",
    stacks: { webapp: stack },
    server: via,
  }) as never;

describe("an adopted edge folder behind the shared edge's API (#2744)", () => {
  it("collects a stack's routes for the API and leaves the folder alone", () => {
    const before = tree(edge.stateDir);
    const via = server();
    writeStackRoutes(context(via), stack, resolved);
    expect([...via.pending.keys()]).toEqual(["webapp-main"]);
    expect(tree(edge.stateDir)).toEqual(before);
  });

  it("claims and releases no stack in the folder", () => {
    const before = tree(edge.stateDir);
    expect(claimStack(edge, "webapp", ["app"])).toBe(false);
    expect(tree(edge.stateDir)).toEqual(before);
    put("claims/webapp.json", JSON.stringify(thisDen()));
    const claimed = tree(edge.stateDir);
    releaseClaim(edge, "webapp");
    expect(tree(edge.stateDir)).toEqual(claimed);
    expect(() => releaseStackByName(edge.stateDir, "webapp")).toThrow(
      expect.objectContaining({ code: "edge_adopted.stopped" }),
    );
    expect(tree(edge.stateDir)).toEqual(claimed);
  });

  it("stops a stack's containers and leaves the folder's route files", () => {
    const before = tree(edge.stateDir);
    const down = jest.fn();
    downBeforeUnrouting({
      edge,
      container: "den-edge",
      project: "webapp-main",
      networks: [],
      shared: true,
      down,
      rejoin: () => undefined,
    });
    expect(down).toHaveBeenCalledTimes(1);
    expect(tree(edge.stateDir)).toEqual(before);
  });

  it("stack down through the API succeeds and leaves the folder alone", () => {
    put("claims/webapp.json", JSON.stringify(thisDen()));
    const before = tree(edge.stateDir);
    stackDown(context(server()), stack);
    expect(tree(edge.stateDir)).toEqual(before);
  });

  it("stack up without the API stops before it writes anything", () => {
    const before = tree(edge.stateDir);
    expect(() => stackUp(context(), stack)).toThrow(
      expect.objectContaining({ code: "edge_adopted.stopped" }),
    );
    expect(tree(edge.stateDir)).toEqual(before);
  });
});
