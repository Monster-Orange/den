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
import * as yaml from "yaml";

const mockSpawnSync = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
}));

import {
  rejoinEdgeNetworks,
  stackDown,
  stackDownForRestart,
  stackRestartService,
  stackStopService,
  stackUp,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import {
  assertStackFree,
  orphanClaims,
  releaseStackByName,
  routeHeader,
} from "../../../src/projects/stacks/claims.js";
import { sharedEdgeLines } from "../../../src/doctor/doctor-claims.js";
import { readEdgeConfig, readStackEdge } from "../../../src/edge/config.js";
import { edgeUp } from "../../../src/edge/runtime.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

const EDGE = "acme-edge";
let tmp: string;
let stateDir: string;
let up: Set<string>;
let edge: Map<string, string[]>;
let linked: Map<string, string[]>;
let foreign: Set<string>;
let configFails: boolean;
let edgeRunning: boolean;
const saved = { home: process.env.DEN_HOME, path: process.env.PATH };

function docker(args: string[]): { status: number; stdout: string } {
  const ok = (stdout = "") => ({ status: 0, stdout });
  const project = args[args.indexOf("-p") + 1];
  if (args[0] === "compose") {
    if (args.includes("config") && configFails)
      return { status: 1, stdout: "" };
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
    if (net)
      return ok([...up].filter((u) => `${u}_default` === net).join("\n"));
    const filter = args.find((a) => a.startsWith("label=com.docker.compose."));
    const p = filter?.split("=")[2] ?? "";
    if (args.includes("-a") && foreign.has(p)) return ok("stray-1\t\t");
    if (!up.has(p)) return ok();
    if (args.includes("-q")) return ok(`id-${p}`);
    return ok(
      args.join(" ").includes(".Networks")
        ? [`${p}_default`, ...(linked.get(p) ?? [])].join(",")
        : "",
    );
  }
  if (args[0] === "inspect" && args.at(-1) === EDGE) {
    if (args.includes("{{.State.Running}}")) return ok(String(edgeRunning));
    return ok(
      JSON.stringify(
        Object.fromEntries(
          [...edge].map(([n, a]) => [n, { Aliases: [EDGE, ...a] }]),
        ),
      ),
    );
  }
  if (args[0] === "network" && args[1] === "connect") {
    const [net, container] = args.slice(-2);
    if (container === EDGE)
      edge.set(
        net,
        args.filter((_, i) => args[i - 1] === "--alias"),
      );
  }
  if (args[0] === "network" && args[1] === "disconnect")
    if (args.at(-1) === EDGE) edge.delete(args.at(-2)!);
  return ok();
}

function command(cmd: string, args: string[]) {
  if (cmd !== "mkcert") return { stderr: "", ...docker(args) };
  for (const flag of ["-cert-file", "-key-file"])
    fs.writeFileSync(args[args.indexOf(flag) + 1], "fake\n");
  return { status: 0, stdout: "", stderr: "" };
}

const calls = (cmd: string) =>
  mockSpawnSync.mock.calls
    .filter((c) => c[0] === cmd)
    .map((c) => c[1] as string[]);

const edgeLifecycle = () =>
  calls("docker").filter(
    (a) =>
      a.includes(`${EDGE}`) &&
      ["start", "stop", "restart", "rm", "kill", "run", "create"].includes(
        a[0],
      ),
  );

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

function context(
  workspace: string,
  extra: Partial<EdgeConfig> = {},
  stacks: Record<string, StackConfig> = {
    registry: stack("registry", { api: "web:80" }),
  },
): StackContext {
  return {
    edge: {
      org: "acme",
      domain: "acme.test",
      aliases: [],
      stateDir,
      routes: {},
      workspaces: [],
      ports: null,
      networks: [],
      dockerLabels: null,
      tls: { strategy: "none" },
      ...extra,
    } as unknown as EdgeConfig,
    stacks,
    workspace,
  };
}

const asDen = (name: string) => {
  process.env.DEN_HOME = path.join(tmp, name);
};
const routeFile = (project: string) =>
  path.join(stateDir, "dynamic", `stack-${project}.yml`);
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e as { code?: string; owner?: { root: string } | null };
  }
  return null;
};

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-unmanaged-stacks-"));
  stateDir = path.join(tmp, "edge-state");
  fs.mkdirSync(path.join(tmp, "repo"));
  fs.mkdirSync(path.join(stateDir, "dynamic"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "bin"));
  fs.writeFileSync(path.join(tmp, "bin", "mkcert"), "#!/bin/sh\n", {
    mode: 0o755,
  });
  process.env.PATH = `${path.join(tmp, "bin")}:${saved.path}`;
  up = new Set();
  edge = new Map([[EDGE, []]]);
  linked = new Map();
  foreign = new Set();
  configFails = false;
  edgeRunning = true;
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation((...a: unknown[]) =>
    command(a[0] as string, a[1] as string[]),
  );
  asDen("first");
});

afterEach(() => {
  process.env.PATH = saved.path;
  if (saved.home === undefined) delete process.env.DEN_HOME;
  else process.env.DEN_HOME = saved.home;
  fs.rmSync(tmp, { recursive: true, force: true });
});

function root(managed: boolean): string {
  const dir = fs.mkdtempSync(path.join(tmp, "root-"));
  fs.mkdirSync(path.join(dir, "config"));
  fs.writeFileSync(
    path.join(dir, "config", "den.yml"),
    [
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      `  state_dir: ${stateDir}`,
      "  tls: none",
      ...(managed ? [] : ["  managed: false"]),
      "",
    ].join("\n"),
  );
  return dir;
}

describe("1: stacks run without touching the edge's lifecycle", () => {
  it("managed: false has a stack edge, while the edge's writers still get none", () => {
    const r = root(false);
    expect(readStackEdge(r)).toMatchObject({
      org: "acme",
      stateDir,
      managed: false,
    });
    expect(() => readEdgeConfig(r)).toThrow();
    expect(readStackEdge(root(true)).managed).not.toBe(false);
  });

  it("up, restart and down start, stop and recreate nothing of the edge's", () => {
    const ctx = context("main", { managed: false });
    stackUp(ctx, ctx.stacks.registry);
    stackRestartService(ctx, ctx.stacks.registry, "web");
    stackStopService(ctx, ctx.stacks.registry, "web");
    stackDown(ctx, ctx.stacks.registry);
    expect(edgeLifecycle()).toEqual([]);
  });

  it("edgeUp refuses a config another Den manages", async () => {
    await expect(
      edgeUp(context("main", { managed: false }).edge),
    ).rejects.toMatchObject({ code: "stack_edge.unmanaged" });
    expect(calls("docker")).toEqual([]);
  });

  it("an edge that is not running is a code, before any container starts", () => {
    edgeRunning = false;
    const ctx = context("main", { managed: false });
    expect(code(() => stackUp(ctx, ctx.stacks.registry))?.code).toBe(
      "stack_edge.not_running",
    );
    expect(up.size).toBe(0);
  });
});

describe("2: routes join and leave the shared edge by its watched folder", () => {
  it("writes the route file on up and removes it on down", () => {
    const ctx = context("main", { managed: false });
    stackUp(ctx, ctx.stacks.registry);
    const doc = yaml.parse(
      fs.readFileSync(routeFile("registry-main"), "utf-8"),
    );
    expect(Object.keys(doc.http.routers)).toEqual(["stack-registry-api"]);
    stackDown(ctx, ctx.stacks.registry);
    expect(fs.existsSync(routeFile("registry-main"))).toBe(false);
    expect(fs.readdirSync(path.join(stateDir, "dynamic"))).toEqual([]);
  });

  it("brings its own certificate for its stack names, signed by the edge's CA", () => {
    const ca = path.join(stateDir, "ca");
    fs.mkdirSync(ca);
    for (const f of ["rootCA.pem", "rootCA-key.pem"])
      fs.writeFileSync(path.join(ca, f), "fake\n");
    const ctx = context("main", {
      managed: false,
      tls: { strategy: "mkcert", ca: null },
    });
    stackUp(ctx, ctx.stacks.registry);
    const doc = yaml.parse(
      fs.readFileSync(routeFile("registry-main"), "utf-8"),
    );
    expect(doc.tls.certificates).toEqual([
      {
        certFile: "/etc/edge/certs/stack-registry-main.pem",
        keyFile: "/etc/edge/certs/stack-registry-main-key.pem",
      },
    ]);
    const [args] = calls("mkcert");
    expect(args).toContain("*.registry.acme.test");
    const env = mockSpawnSync.mock.calls.find((c) => c[0] === "mkcert")![2] as {
      env: NodeJS.ProcessEnv;
    };
    expect(env.env.CAROOT).toBe(ca);
    stackDown(ctx, ctx.stacks.registry);
    expect(fs.readdirSync(path.join(stateDir, "certs"))).toEqual([]);
  });

  it("a CA key it can't read is a code, and the file's mode stays", () => {
    const ca = path.join(stateDir, "ca");
    fs.mkdirSync(ca);
    fs.writeFileSync(path.join(ca, "rootCA.pem"), "fake\n");
    const key = path.join(ca, "rootCA-key.pem");
    fs.writeFileSync(key, "fake\n", { mode: 0o000 });
    const ctx = context("main", {
      managed: false,
      tls: { strategy: "mkcert", ca: null },
    });
    expect(code(() => stackUp(ctx, ctx.stacks.registry))?.code).toBe(
      "stack_cert.ca_unreadable",
    );
    expect(fs.statSync(key).mode & 0o777).toBe(0);
    expect(
      sharedEdgeLines("Den", "den", () => ctx.edge).checks.map((c) => c.id),
    ).toEqual(["edge_stack_ca"]);
    expect(up.size).toBe(0);
  });
});

describe("3: a name another Den owns is refused, naming that Den", () => {
  const both = () => ({
    first: context("main"),
    second: context("other", { managed: false }),
  });

  it("refuses up, restart, stop and down by the second Den", () => {
    const { first, second } = both();
    stackUp(first, first.stacks.registry);
    const before = fs.readFileSync(routeFile("registry-main"), "utf-8");
    asDen("second");
    const s = second.stacks.registry;
    for (const verb of [
      () => stackUp(second, s),
      () => stackRestartService(second, s, "web"),
      () => stackStopService(second, s, "web"),
      () => stackDown(second, s),
    ]) {
      const e = code(verb);
      expect(e?.code).toBe("stack_claim.stack_taken");
      expect(e?.owner?.root).toEqual(expect.any(String));
    }
    expect([...up]).toEqual(["registry-main"]);
    expect(fs.readFileSync(routeFile("registry-main"), "utf-8")).toBe(before);
  });

  it("holds in the other direction, and down frees the name", () => {
    const { first, second } = both();
    asDen("second");
    stackUp(second, second.stacks.registry);
    asDen("first");
    expect(code(() => stackUp(first, first.stacks.registry))?.code).toBe(
      "stack_claim.stack_taken",
    );
    asDen("second");
    stackDown(second, second.stacks.registry);
    asDen("first");
    stackUp(first, first.stacks.registry);
    expect(up.has("registry-main")).toBe(true);
  });

  it("refuses a host already routed by a file written before claims", () => {
    fs.writeFileSync(
      routeFile("registry-main"),
      "http:\n  routers:\n    x:\n      rule: Host(`api.registry.acme.test`)\n      service: x@file\n",
    );
    const { second } = both();
    asDen("second");
    expect(code(() => stackUp(second, second.stacks.registry))?.code).toBe(
      "stack_claim.host_taken",
    );
    expect(up.size).toBe(0);
  });

  it("keeps a claim whose Den is gone until someone releases it", () => {
    fs.mkdirSync(path.join(stateDir, "claims"));
    fs.writeFileSync(
      path.join(stateDir, "claims", "registry.json"),
      JSON.stringify({ id: "gone", name: "gone", root: path.join(tmp, "no") }),
    );
    const { second } = both();
    expect(code(() => stackUp(second, second.stacks.registry))?.code).toBe(
      "stack_claim.stack_taken",
    );
    expect(orphanClaims(stateDir).map((c) => c.stack)).toEqual(["registry"]);
    const doctor = () =>
      sharedEdgeLines("Den", "den", () => second.edge).checks.map((c) => c.id);
    expect(doctor()).toEqual(["edge_stack_claims"]);
    expect(releaseStackByName(stateDir, "registry")).toBe(true);
    expect(doctor()).toEqual([]);
    stackUp(second, second.stacks.registry);
  });

  it("only the owning Den releases a claim of a Den that is still there", () => {
    const { first } = both();
    stackUp(first, first.stacks.registry);
    asDen("second");
    expect(code(() => releaseStackByName(stateDir, "registry"))?.code).toBe(
      "stack_claim.stack_taken",
    );
    asDen("first");
    expect(releaseStackByName(stateDir, "registry")).toBe(true);
  });
});

describe("4: containers reach the second Den's hosts by name", () => {
  it("joins the edge to the stack's network with every routed host", () => {
    const ctx = context("main", { managed: false });
    stackUp(ctx, ctx.stacks.registry);
    expect(edge.get("registry-main_default")).toContain(
      "api.registry.acme.test",
    );
  });

  it("the managed Den rejoins the other Den's networks after it recreates the edge", () => {
    const second = context("main", { managed: false });
    asDen("second");
    stackUp(second, second.stacks.registry);
    edge = new Map([[EDGE, []]]);
    linked = new Map();
    asDen("first");
    rejoinEdgeNetworks([context("main", {}, {})], () => {});
    expect(edge.get("registry-main_default")).toContain(
      "api.registry.acme.test",
    );
  });
});

describe("5: the second Den's up joins the edge to the other stacks' networks", () => {
  const billing = () =>
    context(
      "other",
      { managed: false },
      { billing: stack("billing", { x: "web:80" }) },
    );
  const host = "x.billing.acme.test";

  it("so the edge Den's running stack reaches the new host at once", () => {
    const first = context("main");
    stackUp(first, first.stacks.registry);
    expect(edge.get("registry-main_default")).not.toContain(host);
    linked.set("registry-main", ["ledger-main--registry"]);
    asDen("second");
    const second = billing();
    stackUp(second, second.stacks.billing);
    rejoinEdgeNetworks([second], () => {});
    expect(edge.get("registry-main_default")).toContain(host);
    expect(edge.has("ledger-main--registry")).toBe(false);
  });

  it("leaves a stopped stack's route file alone", () => {
    const first = context("main");
    stackUp(first, first.stacks.registry);
    up.delete("registry-main");
    edge.delete("registry-main_default");
    asDen("second");
    const second = billing();
    stackUp(second, second.stacks.billing);
    rejoinEdgeNetworks([second], () => {});
    expect(edge.has("registry-main_default")).toBe(false);
  });
});

describe("6: a refused up leaves no claim behind", () => {
  const billing = (workspace: string, extra: Partial<EdgeConfig> = {}) =>
    context(workspace, extra, { billing: stack("billing", { x: "web:80" }) });
  const claim = () => path.join(stateDir, "claims", "billing.json");

  it("so the owner's own down is not blocked", () => {
    foreign.add("billing-other");
    asDen("second");
    const second = billing("other", { managed: false });
    expect(() => stackUp(second, second.stacks.billing)).toThrow();
    expect(fs.existsSync(claim())).toBe(false);
    expect(fs.existsSync(routeFile("billing-other"))).toBe(false);
    asDen("first");
    const first = billing("main");
    expect(code(() => stackDown(first, first.stacks.billing))).toBeNull();
  });

  it("also when the up fails before anything starts", () => {
    asDen("second");
    const second = billing("other", { managed: false });
    configFails = true;
    expect(() => stackUp(second, second.stacks.billing)).toThrow();
    expect(fs.existsSync(claim())).toBe(false);
    configFails = false;
    asDen("first");
    const first = billing("main");
    expect(code(() => stackDown(first, first.stacks.billing))).toBeNull();
  });

  it("and keeps a claim this Den already holds", () => {
    asDen("second");
    const second = billing("other", { managed: false });
    stackUp(second, second.stacks.billing);
    configFails = true;
    expect(() => stackUp(second, second.stacks.billing)).toThrow();
    expect(fs.existsSync(claim())).toBe(true);
  });

  it("and keeps it for a running stack that has no routes", () => {
    asDen("second");
    const second = context(
      "other",
      { managed: false },
      { billing: stack("billing", {}) },
    );
    stackUp(second, second.stacks.billing);
    expect(fs.existsSync(claim())).toBe(true);
    configFails = true;
    expect(() => stackUp(second, second.stacks.billing)).toThrow();
    expect(fs.existsSync(claim())).toBe(true);
  });
});

describe("a stack is refused only for the hosts it would route itself", () => {
  const rule = (...hosts: string[]) =>
    `http:\n  routers:\n    x:\n      rule: ${hosts.map((h) => `Host(\`${h}\`)`).join(" || ")}\n      service: x@file\n`;
  const otherDenRoutes = (project: string, ...hosts: string[]) => {
    asDen("other");
    fs.writeFileSync(
      routeFile(project),
      routeHeader("shop", []) + rule(...hosts),
    );
    asDen("first");
  };
  const free = (stackName: string, routes: string[]) =>
    code(() => assertStackFree(context("main").edge, stackName, routes)) as {
      code?: string;
      message?: string;
    } | null;

  it("another Den's own address inside the stack's zone is no clash for a stack that does not route it", () => {
    otherDenRoutes("den-web", "den.acme.acme.test");
    expect(free("acme", ["web"])).toBeNull();
  });

  it("a host the stack would route itself is a clash, and the message names it", () => {
    otherDenRoutes("shop-main", "web.acme.acme.test");
    const e = free("acme", ["web"]);
    expect(e?.code).toBe("stack_claim.host_taken");
    expect(e?.message).toContain("web.acme.acme.test");
  });

  it("a stack that does route a host like den.acme.<domain> is still refused", () => {
    otherDenRoutes("den-web", "den.acme.acme.test");
    expect(free("acme", ["den"])?.code).toBe("stack_claim.host_taken");
  });

  it("compares hosts without regard to case, and across the edge's aliases", () => {
    otherDenRoutes("shop-main", "WEB.Acme.ACME.test");
    expect(free("acme", ["web"])?.code).toBe("stack_claim.host_taken");
    fs.rmSync(routeFile("shop-main"));
    otherDenRoutes("shop-main", "web.acme.alias.test");
    const edge = {
      ...context("main").edge,
      aliases: ["alias.test"],
    } as EdgeConfig;
    expect(code(() => assertStackFree(edge, "acme", ["web"]))?.code).toBe(
      "stack_claim.host_taken",
    );
  });

  it("this Den's own route files are ignored", () => {
    fs.writeFileSync(
      routeFile("acme-main"),
      routeHeader("acme", []) + rule("web.acme.acme.test"),
    );
    expect(free("acme", ["web"])).toBeNull();
  });
});

describe("a stack started before claims keeps its name (issue 2584)", () => {
  const second = () =>
    context(
      "other",
      { managed: false },
      { registry: stack("registry", { web: "web:80" }) },
    );
  const headerless = () => {
    const f = routeFile("registry-main");
    const [, ...rest] = fs.readFileSync(f, "utf-8").split("\n");
    fs.writeFileSync(f, rest.join("\n"));
  };

  it.each([
    ["with its header", () => {}],
    ["with no header, by its router names", headerless],
  ])("%s", (_, age) => {
    const first = context("main");
    stackUp(first, first.stacks.registry);
    age();
    fs.rmSync(path.join(stateDir, "claims"), { recursive: true });
    asDen("second");
    const s = second();
    expect(code(() => stackUp(s, s.stacks.registry))?.code).toBe(
      "stack_claim.host_taken",
    );
    asDen("first");
    expect(code(() => stackDown(first, first.stacks.registry))).toBeNull();
  });

  it("another stack's router is not mistaken for this name's", () => {
    fs.writeFileSync(
      routeFile("registry-x-main"),
      "http:\n  routers:\n    stack-registry-x-api:\n      rule: Host(`api.registry-x.acme.test`)\n      service: x@file\n",
    );
    asDen("second");
    const s = second();
    expect(code(() => stackUp(s, s.stacks.registry))).toBeNull();
  });
});

describe("a second Den on another domain leaves a running stack its name (issue 2616)", () => {
  const second = () =>
    context(
      "other",
      { managed: false, domain: "other.test" },
      { registry: stack("registry", { web: "web:80" }) },
    );
  const rewrite = (to: (lines: string[]) => string[]) => {
    const f = routeFile("registry-main");
    fs.writeFileSync(f, to(fs.readFileSync(f, "utf-8").split("\n")).join("\n"));
  };

  it.each([
    ["no header, by its router names", (lines: string[]) => lines.slice(1)],
    [
      "a den-claim header and no claim file",
      (lines: string[]) => [
        routeHeader("registry", []).trimEnd(),
        ...lines.filter((l) => !l.startsWith("# den-claim: ")),
      ],
    ],
  ])("%s", (_, age) => {
    const first = context("main");
    stackUp(first, first.stacks.registry);
    rewrite(age);
    fs.rmSync(path.join(stateDir, "claims"), { recursive: true });
    asDen("second");
    const s = second();
    expect(code(() => stackUp(s, s.stacks.registry))?.code).toBe(
      "stack_claim.host_taken",
    );
    asDen("first");
    expect(code(() => stackDown(first, first.stacks.registry))).toBeNull();
    expect(up.size).toBe(0);
  });
});

describe("the claim's holder can always stop its stack (issue 2617)", () => {
  const otherRoutesMyHost = () => {
    asDen("second");
    fs.writeFileSync(
      routeFile("shop-other"),
      routeHeader("shop", []) +
        "http:\n  routers:\n    x:\n      rule: Host(`api.registry.acme.test`)\n      service: x@file\n",
    );
    asDen("first");
  };

  it("down works, frees the claim and leaves the other Den's route", () => {
    const first = context("main");
    stackUp(first, first.stacks.registry);
    otherRoutesMyHost();
    expect(code(() => stackDown(first, first.stacks.registry))).toBeNull();
    expect(up.size).toBe(0);
    expect(fs.existsSync(path.join(stateDir, "claims", "registry.json"))).toBe(
      false,
    );
    expect(fs.existsSync(routeFile("shop-other"))).toBe(true);
  });

  it("so does stopping one service", () => {
    const first = context("main");
    stackUp(first, first.stacks.registry);
    otherRoutesMyHost();
    expect(
      code(() => stackStopService(first, first.stacks.registry, "web")),
    ).toBeNull();
  });

  it("a restart is still refused before anything goes down", () => {
    const first = context("main");
    stackUp(first, first.stacks.registry);
    otherRoutesMyHost();
    expect(
      code(() => stackDownForRestart(first, first.stacks.registry))?.code,
    ).toBe("stack_claim.host_taken");
    expect([...up]).toEqual(["registry-main"]);
  });

  it("a Den with no claim is still refused", () => {
    otherRoutesMyHost();
    const first = context("main");
    for (const verb of [
      () => stackDown(first, first.stacks.registry),
      () => stackStopService(first, first.stacks.registry, "web"),
    ])
      expect(code(verb)?.code).toBe("stack_claim.host_taken");
  });
});

describe("a second Den serves its own site addresses (issue 2584)", () => {
  it("at den.<customer>.<domain>, its stack <customer> serves <app>.<customer>.<domain>", () => {
    fs.writeFileSync(
      routeFile("den-web"),
      "http:\n  routers:\n    den-web:\n      rule: Host(`den.acme.acme.test`)\n      service: x@file\n",
    );
    asDen("second");
    const s = context(
      "main",
      { managed: false },
      { acme: stack("acme", { app: "web:80" }) },
    );
    stackUp(s, s.stacks.acme);
    expect(fs.readFileSync(routeFile("acme-main"), "utf-8")).toContain(
      "Host(`app.acme.acme.test`)",
    );
  });
});
