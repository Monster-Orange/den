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
import { restoreAfterUndo } from "../../../src/ui/server/edge-proof-start.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import {
  claimStack,
  releaseClaim,
  releaseStackByName,
  thisDen,
} from "../../../src/projects/stacks/claims.js";
import { writeStackRoutes } from "../../../src/projects/stacks/route-write.js";
import {
  assertStackStartable,
  stackDown,
  stackUp,
} from "../../../src/projects/stacks/runtime.js";
import { downBeforeUnrouting } from "../../../src/projects/stacks/stop-order.js";
import type {
  ResolvedProject,
  StackConfig,
} from "../../../src/projects/stacks/types.js";
import { getProfile } from "../../../src/shared/paths.js";
import { envName } from "../../../src/shared/profile.js";

let mockContainers = "";
const mockRan: string[][] = [];

jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (_cmd: string, args: string[] = []) => {
    mockRan.push(args);
    const listing = args[0] === "ps" && args.includes("-a");
    return {
      status: 0,
      stdout: listing
        ? mockContainers
        : args.includes("den-edge")
          ? "true\n"
          : "",
      stderr: "",
    };
  },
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
  mockContainers = "";
  mockRan.length = 0;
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

describe("a second Den behind the shared edge's API (#2744)", () => {
  const theirs = () => {
    edge = {
      ...edge,
      managed: false,
      tls: { strategy: "files" },
    } as unknown as EdgeConfig;
    put(
      "dynamic/routes.yml",
      "http:\n  routers:\n    stack-webapp-app:\n      rule: Host(`app.webapp.acme.localhost`)\n",
    );
  };

  it("leaves a route's name to the server, to start, stop and claim", () => {
    theirs();
    expect(() => assertStackStartable(context(server()), stack)).not.toThrow();
    expect(claimStack(edge, "webapp", ["app"], true)).toBe(false);
    expect(() => stackDown(context(server()), stack)).not.toThrow();
  });

  const claimedElsewhere = () => {
    theirs();
    put(
      "claims/webapp.json",
      JSON.stringify({ id: "other", name: "den2", root: "/other" }),
    );
  };

  it("frees a name claimed before the takeover once that Den's containers are gone", () => {
    claimedElsewhere();
    const before = tree(edge.stateDir);
    expect(() => assertStackStartable(context(server()), stack)).not.toThrow();
    expect(() => stackDown(context(server()), stack)).not.toThrow();
    expect(tree(edge.stateDir)).toEqual(before);
  });

  it("refuses another Den's claimed name while the folder is not adopted", () => {
    claimedElsewhere();
    fs.rmSync(path.join(edge.stateDir, ADOPTED_FILE));
    expect(() => assertStackStartable(context(server()), stack)).toThrow(
      expect.objectContaining({ code: "stack_claim.stack_taken" }),
    );
  });

  it("stack up is refused when another Den's containers have the name", () => {
    theirs();
    mockContainers = "webapp-main-frontend-1\tanother-den\t/other/compose.yml";
    const before = tree(edge.stateDir);
    expect(() => stackUp(context(server()), stack)).toThrow(
      "webapp-main-frontend-1",
    );
    expect(mockRan.filter((a) => a.includes("up"))).toEqual([]);
    expect(tree(edge.stateDir)).toEqual(before);
  });

  it("without the API the managing Den's name still wins", () => {
    theirs();
    fs.rmSync(path.join(edge.stateDir, ADOPTED_FILE));
    expect(() => assertStackStartable(context(), stack)).toThrow(
      expect.objectContaining({ code: "stack_claim.host_taken" }),
    );
  });
});

describe("going back to files when the proof sync fails (#2744)", () => {
  it("still rejoins the running stacks, and fails so it runs again", () => {
    const rejoin = jest.fn();
    const log = jest.fn();
    expect(() =>
      restoreAfterUndo(
        () => {
          throw new Error("disk");
        },
        rejoin,
        log,
      ),
    ).toThrow();
    expect(rejoin).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.any(String), "warn");
  });
});
