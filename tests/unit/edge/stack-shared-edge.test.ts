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
  rejoinEdgeNetworks,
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

const resolved: ResolvedProject = {
  name: "webapp-main",
  services: { backend: {}, frontend: {} },
};

const theirs = (rule: string, owner?: string): string =>
  (owner ? `# Owner: ${owner}\n` : "") +
  `http:\n  routers:\n    r:\n      rule: ${rule}\n      service: r\n  services:\n    r: {}\n`;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-stack-shared-"));
  fs.mkdirSync(path.join(tmp, "repo"));
  fs.mkdirSync(path.join(tmp, "state", "dynamic"), { recursive: true });
  s = {
    name: "webapp",
    repo: "webapp",
    repoPath: path.join(tmp, "repo"),
    files: ["docker-compose.yml"],
    routes: { app: "frontend:3000" },
    generate: [],
    uses: [],
    env: {},
    profiles: [],
  };
  ctx = {
    edge: {
      org: "acme",
      domain: "acme.localhost",
      aliases: ["acme.test"],
      stateDir: path.join(tmp, "state"),
      routes: {},
      workspaces: [],
      ports: null,
      tls: { strategy: "mkcert", ca: null },
    } as unknown as EdgeConfig,
    stacks: { webapp: s },
    workspace: "main",
  };
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation((...a: unknown[]) => {
    const args = a[1] as string[];
    if (args.includes("config"))
      return { status: 0, stdout: JSON.stringify(resolved), stderr: "" };
    return { status: 0, stdout: "", stderr: "" };
  });
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("a Den that runs the edge, and a stack another Den already routes", () => {
  it("is refused, naming that Den, on the host or on another host of the same stack name", () => {
    for (const host of ["app.webapp.acme.localhost", "api.webapp.acme.test"]) {
      fs.writeFileSync(
        path.join(tmp, "state", "dynamic", "stack-12345678.webapp-main.yml"),
        theirs(`Host(\`${host}\`)`, "second-den (12345678)"),
      );
      expect(() => stackUp(ctx, s)).toThrow(
        new RegExp(
          `${host.replace(/\./g, "\\.")} is already routed by the Den "second-den" \\(id 12345678, stack-12345678\\.webapp-main\\.yml\\)`,
        ),
      );
    }
    expect(
      mockSpawnSync.mock.calls.filter(
        (c) => (c[1] as string[])[0] === "compose",
      ),
    ).toEqual([]);
  });

  it("keeps its own habits: files with no owner line, and other stack names, are no clash", () => {
    fs.writeFileSync(
      path.join(tmp, "state", "dynamic", "stack-webapp-other.yml"),
      theirs("Host(`app.webapp.acme.localhost`)"),
    );
    fs.writeFileSync(
      path.join(tmp, "state", "dynamic", "stack-12345678.shop-main.yml"),
      theirs("Host(`app.shop.acme.localhost`)", "second-den (12345678)"),
    );
    expect(() => stackUp(ctx, s)).not.toThrow();
  });
});

describe("the edge's own Den rejoining after it recreates the edge", () => {
  it("joins a second Den's running stack to the edge, by its route file", () => {
    fs.writeFileSync(
      path.join(tmp, "state", "dynamic", "stack-12345678.shop-main.yml"),
      theirs("Host(`app.shop.acme.localhost`)", "second-den (12345678)"),
    );
    mockSpawnSync.mockImplementation((...a: unknown[]) => {
      const args = a[1] as string[];
      const out = (stdout: string) => ({ status: 0, stdout, stderr: "" });
      if (args[0] === "ps" && args.some((x) => x.includes("{{.Networks}}")))
        return out(
          args.includes("label=com.docker.compose.project=shop-main")
            ? "shop-main_default,shop-main--db\nbridge\n"
            : "",
        );
      if (args[0] === "inspect") return out("{}");
      return out("");
    });
    const lines: string[] = [];
    expect(rejoinEdgeNetworks([ctx], (l) => lines.push(l))).toEqual([
      "shop-main_default",
    ]);
    const connect = mockSpawnSync.mock.calls
      .map((c) => c[1] as string[])
      .filter((a) => a[0] === "network" && a[1] === "connect");
    expect(connect).toEqual([
      [
        "network",
        "connect",
        "--alias",
        "app.shop.acme.localhost",
        "--alias",
        "app.webapp.acme.localhost",
        "--alias",
        "app.webapp.acme.test",
        "shop-main_default",
        "acme-edge",
      ],
    ]);
    expect(lines).toEqual(["  rejoined shop-main_default (shop-main)"]);
  });

  it("ignores a route file with no owner line, as for any project outside its config", () => {
    fs.writeFileSync(
      path.join(tmp, "state", "dynamic", "stack-stranger-main.yml"),
      theirs("Host(`app.stranger.acme.localhost`)"),
    );
    mockSpawnSync.mockImplementation((...a: unknown[]) => {
      const args = a[1] as string[];
      const out = (stdout: string) => ({ status: 0, stdout, stderr: "" });
      if (args[0] === "ps" && args.some((x) => x.includes("{{.Networks}}")))
        return out(
          args.includes("label=com.docker.compose.project=stranger-main")
            ? "stranger-main_default\n"
            : "",
        );
      return out("{}");
    });
    expect(rejoinEdgeNetworks([ctx], () => undefined)).toEqual([]);
    expect(
      mockSpawnSync.mock.calls.filter(
        (c) => (c[1] as string[])[1] === "connect",
      ),
    ).toEqual([]);
  });
});

describe("take-over in a Den that runs its own edge", () => {
  it("is refused: it is for edge.managed: false", () => {
    expect(() => stackUp(ctx, s, { takeOver: true })).toThrow(
      /--take-over-secrets is for a Den with edge\.managed: false/,
    );
    expect(
      mockSpawnSync.mock.calls.filter(
        (c) => (c[1] as string[])[0] === "compose",
      ),
    ).toEqual([]);
  });
});

describe("take-over names the stacks it is for", () => {
  it("a stack in the start order that the request did not name is refused, not taken over", () => {
    const edge = { ...ctx.edge, stateDir: path.join(tmp, "state") };
    const second: StackContext = {
      ...ctx,
      edge,
      shared: { id: "12345678", name: "second-den" },
      takeOver: ["other"],
    };
    s.generate = ["SECRET_KEY"];
    s.routes = {};
    const old = path.join(tmp, "state", "stacks", "webapp-main");
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(old, "generated.env"), "SECRET_KEY=old\n");
    mockSpawnSync.mockImplementation((...a: unknown[]) => {
      const args = a[1] as string[];
      return {
        status: 0,
        stdout: args.includes("{{.State.Running}}") ? "true" : "",
        stderr: "",
      };
    });
    expect(() => stackUp(second, s)).toThrow(/--take-over-secrets/);
    expect(
      fs.existsSync(path.join(tmp, "state", "stacks", "12345678.webapp-main")),
    ).toBe(false);
  });
});
