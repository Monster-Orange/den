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
  stackDown,
  stackRestartService,
  stackStopService,
  stackUp,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

const EDGE = "acme-edge";
let tmp: string;
let ctx: StackContext;
let up: Set<string>;
let edge: Map<string, string[]>;
let shared: string | null;

const networksOf = (project: string) => [`${project}_default`];
const reaches = (project: string, host: string) =>
  networksOf(project).some((n) => edge.get(n)?.includes(host));

function docker(args: string[]): { status: number; stdout: string } {
  const ok = (stdout = "") => ({ status: 0, stdout });
  const project = args[args.indexOf("-p") + 1];
  if (args[0] === "compose") {
    if (args.includes("config"))
      return ok(
        JSON.stringify({
          name: project,
          services: { web: {} },
          networks: { default: { name: `${project}_default` } },
        }),
      );
    if (args.includes("up")) up.add(project);
    if (args.includes("down")) up.delete(project);
    return ok();
  }
  if (args[0] === "ps") {
    const net = args.find((a) => a.startsWith("network="))?.slice(8);
    if (net) {
      const on = [...up].filter(
        (u) => networksOf(u).includes(net) || net === shared,
      );
      return ok(on.join("\n"));
    }
    const filter = args.find((a) => a.startsWith("label=com.docker.compose."));
    const p = filter?.split("=")[2] ?? "";
    if (!up.has(p)) return ok();
    if (args.includes("-q")) return ok(`id-${p}`);
    return ok(
      args.join(" ").includes(".Networks") ? networksOf(p).join(",") : "",
    );
  }
  if (args[0] === "inspect" && args.at(-1) === EDGE)
    return ok(
      JSON.stringify(
        Object.fromEntries(
          [...edge].map(([n, a]) => [n, { Aliases: [EDGE, ...a] }]),
        ),
      ),
    );
  if (args[0] === "network" && args[1] === "connect") {
    const [net, container] = args.slice(-2);
    if (container === EDGE) {
      if (edge.has(net))
        return {
          status: 1,
          stdout: "",
          stderr: "already exists",
        } as ReturnType<typeof ok>;
      edge.set(
        net,
        args.filter((_, i) => args[i - 1] === "--alias"),
      );
    }
  }
  if (args[0] === "network" && args[1] === "disconnect") {
    if (args.at(-1) === EDGE) edge.delete(args.at(-2)!);
  }
  return ok();
}

function stack(name: string, routes: Record<string, string>): StackConfig {
  return {
    name,
    repo: name,
    repoPath: path.join(tmp, "repo"),
    files: ["docker-compose.yml"],
    routes,
    generate: [],
    uses: [],
    env: {},
    profiles: [],
  };
}

const disconnects = () =>
  mockSpawnSync.mock.calls
    .map((c) => c[1] as string[])
    .filter((a) => a[0] === "network" && a[1] === "disconnect");

const refresh = () => rejoinEdgeNetworks([ctx], () => {});
const upBoth = () => {
  stackUp(ctx, ctx.stacks.registry);
  stackUp(ctx, ctx.stacks.shop);
  refresh();
};

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-edge-names-"));
  fs.mkdirSync(path.join(tmp, "repo"));
  fs.mkdirSync(path.join(tmp, "state", "dynamic"), { recursive: true });
  up = new Set();
  shared = null;
  edge = new Map([[EDGE, []]]);
  ctx = {
    edge: {
      org: "acme",
      domain: "acme.test",
      aliases: [],
      stateDir: path.join(tmp, "state"),
      routes: {},
      workspaces: [],
      ports: null,
      networks: [],
      dockerLabels: null,
      tls: { strategy: "mkcert", ca: null },
    } as unknown as EdgeConfig,
    stacks: {
      registry: stack("registry", { api: "web:80" }),
      shop: stack("shop", {}),
    },
    workspace: "main",
  };
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation((...a: unknown[]) => ({
    stderr: "",
    ...docker(a[1] as string[]),
  }));
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("routed hosts resolve to the edge from every stack", () => {
  it("a container of one stack reaches another stack's routed host", () => {
    upBoth();
    expect(reaches("shop-main", "api.registry.acme.test")).toBe(true);
    expect(reaches("registry-main", "api.registry.acme.test")).toBe(true);
  });

  it("a stack started before the route's owner learns the host too", () => {
    stackUp(ctx, ctx.stacks.shop);
    stackUp(ctx, ctx.stacks.registry);
    refresh();
    expect(reaches("shop-main", "api.registry.acme.test")).toBe(true);
  });

  it("an included route file's host is reachable", () => {
    fs.writeFileSync(
      path.join(ctx.edge.stateDir, "dynamic", "extra.yml"),
      "http:\n  routers:\n    x:\n      rule: Host(`x.acme.test`) || Host(`y.acme.test`)\n      service: x@file\n",
    );
    upBoth();
    expect(reaches("shop-main", "x.acme.test")).toBe(true);
    expect(reaches("shop-main", "y.acme.test")).toBe(true);
  });

  it("follows a changed edge domain", () => {
    upBoth();
    ctx.edge.domain = "other.test";
    refresh();
    expect(reaches("shop-main", "api.registry.other.test")).toBe(true);
    expect(reaches("shop-main", "api.registry.acme.test")).toBe(false);
  });

  it("picks up a route added later, and drops one removed", () => {
    upBoth();
    ctx.stacks.registry.routes = { api: "web:80", docs: "web:81" };
    stackUp(ctx, ctx.stacks.registry);
    refresh();
    expect(reaches("shop-main", "docs.registry.acme.test")).toBe(true);
    mockSpawnSync.mockClear();
    ctx.stacks.registry.routes = { api: "web:80" };
    stackUp(ctx, ctx.stacks.registry);
    refresh();
    const routes = fs.readFileSync(
      path.join(ctx.edge.stateDir, "dynamic", "stack-registry-main.yml"),
      "utf-8",
    );
    expect(routes).not.toContain("docs.registry.acme.test");
    expect(reaches("shop-main", "api.registry.acme.test")).toBe(true);
    expect(disconnects()).toEqual([]);
  });

  it("stack down leaves the edge on a network another stack is still on", () => {
    upBoth();
    shared = "registry-main_default";
    stackDown(ctx, ctx.stacks.registry);
    expect(edge.has(shared)).toBe(true);
  });

  it("stack down leaves no edge on its networks, and its host still resolves", () => {
    upBoth();
    stackDown(ctx, ctx.stacks.registry);
    refresh();
    expect(edge.has("registry-main_default")).toBe(false);
    expect(reaches("shop-main", "api.registry.acme.test")).toBe(true);
    stackDown(ctx, ctx.stacks.shop);
    expect([...edge.keys()]).toEqual([EDGE]);
  });

  it("starting, restarting and stopping one service rejoins no other stack's network", () => {
    ctx.stacks.blog = stack("blog", { www: "web:80" });
    upBoth();
    const others = [...networksOf("shop-main"), ...networksOf("registry-main")];
    mockSpawnSync.mockClear();
    stackUp(ctx, ctx.stacks.blog, { service: "web" });
    refresh();
    stackRestartService(ctx, ctx.stacks.blog, "web");
    stackStopService(ctx, ctx.stacks.blog, "web");
    refresh();
    stackDown(ctx, ctx.stacks.blog);
    refresh();
    const touched = mockSpawnSync.mock.calls
      .map((c) => c[1] as string[])
      .filter((a) => a[0] === "network" && a.some((x) => others.includes(x)));
    expect(touched).toEqual([]);
    expect(reaches("shop-main", "www.blog.acme.test")).toBe(true);
  });

  it("an unchanged set of hosts reconnects nothing", () => {
    upBoth();
    mockSpawnSync.mockClear();
    expect(refresh()).toEqual([]);
    expect(
      mockSpawnSync.mock.calls.filter((c) =>
        (c[1] as string[]).includes("disconnect"),
      ),
    ).toEqual([]);
  });
});
