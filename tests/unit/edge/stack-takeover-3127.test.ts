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
import * as yaml from "yaml";

const mockSpawnSync = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
}));

import {
  stackDown,
  stackRestart,
  stackRestartService,
  stackUp,
  takeoverTarget,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import { retireChoicesAfter } from "../../../src/projects/stacks/retire-choices.js";
import * as stacksConfig from "../../../src/projects/stacks/config.js";
import { stopProjectStacks } from "../../../src/projects/stacks/project-stop.js";
import { cmdStack } from "../../../src/projects/stack-command.js";
import * as stackStatus from "../../../src/projects/stacks/status.js";
import * as edgeRuntime from "../../../src/edge/runtime.js";
import * as serverRoutes from "../../../src/edge/server-routes.js";
import { thisDen } from "../../../src/projects/stacks/claims.js";
import {
  downOldProject,
  OWN_DATA,
} from "../../../src/projects/stacks/takeover.js";
import { recordStackOwner } from "../../../src/projects/stacks/owners.js";
import * as stackOwners from "../../../src/projects/stacks/owners.js";
import * as denConfig from "../../../src/shared/den-config.js";
import * as workspaces from "../../../src/projects/environment-manager/workspaces.js";
import * as manifests from "../../../src/projects/manifest/read-manifest.js";
import { product } from "../../../src/shared/product.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";

interface Box {
  project: string;
  owner: string;
  files: string;
  network: string;
  volume: string;
  running: boolean;
}

const P = "com.docker.compose.project";
let tmp: string;
let stateDir: string;
let boxes: Map<string, Box>;
let networks: Map<string, string>;
let volumes: Map<string, { project: string; key: string; data: string }>;
let declared: string[];
const saved = { home: process.env.DEN_HOME, root: process.env.DEN_ROOT };

const ok = (stdout = "") => ({ status: 0, stdout, stderr: "" });
const fail = (stderr: string) => ({ status: 1, stdout: "", stderr });

function compose(args: string[]) {
  const project = args[args.indexOf("-p") + 1];
  if (args.includes("config"))
    return ok(
      JSON.stringify({
        name: project,
        services: { web: {} },
        networks: { default: { name: `${project}_default` } },
        volumes: Object.fromEntries(
          declared.map((k) => [k, { name: `${project}_${k}` }]),
        ),
      }),
    );
  if (args.includes("up")) {
    const files = args.filter((_, i) => args[i - 1] === "-f");
    const override = files.find((f) => f.endsWith("override.yml"))!;
    const doc = yaml.parse(fs.readFileSync(override, "utf-8"), {
      logLevel: "error",
    });
    let used = "";
    for (const key of declared) {
      const def = doc.volumes?.[key];
      const name = def?.name ?? `${project}_${key}`;
      if (!volumes.has(name)) {
        if (def?.external) return fail(`external volume ${name} not found`);
        volumes.set(name, { project, key, data: "" });
      }
      used = name;
    }
    networks.set(`${project}_default`, project);
    boxes.set(`${project}-web-1`, {
      project,
      owner: doc.services.web.labels["den.stack.owner"],
      files: files.join(","),
      network: `${project}_default`,
      volume: used,
      running: true,
    });
  }
  if (args.includes("down")) {
    for (const [n, b] of boxes) if (b.project === project) boxes.delete(n);
    networks.delete(`${project}_default`);
  }
  return ok();
}

function docker(args: string[]) {
  const filter = args.find((a) => /^(label|volume|network)=/.test(a)) ?? "";
  const [kind, ...rest] = filter.split("=");
  const value = rest.join("=").replace(`${P}=`, "");
  const format = args[args.indexOf("--format") + 1] ?? "";
  const label = (key: string, value: string) =>
    format.includes(`.Label "${key}"`) ? value : "";
  if (args[0] === "compose") return compose(args);
  if (args[0] === "ps") {
    const all = args.includes("-a");
    const hits = [...boxes].filter(
      ([, b]) =>
        (all || b.running) &&
        (kind === "label"
          ? b.project === value
          : kind === "volume"
            ? b.volume === value
            : b.network === value),
    );
    return ok(
      hits
        .map(([name, b]) => {
          if (args.includes("-q")) return name;
          if (format.includes(".Networks")) return b.network;
          if (format.includes("config_files"))
            return [
              name,
              label("den.stack.owner", b.owner),
              label(`${P}.config_files`, b.files),
            ].join("\t");
          if (format.startsWith("{{.Names}}"))
            return `${name}\t${label(P, b.project)}\t${b.running ? "running" : "exited"}`;
          return label(P, b.project);
        })
        .join("\n"),
    );
  }
  if (args[0] === "rm") for (const n of args.slice(2)) boxes.delete(n);
  if (args[0] === "stop")
    for (const n of args.slice(1)) boxes.get(n)!.running = false;
  if (args[0] === "network" && args[1] === "ls")
    return ok(
      [...networks]
        .filter(([, p]) => p === value)
        .map(([n]) => n)
        .join("\n"),
    );
  if (args[0] === "network" && args[1] === "rm") networks.delete(args[2]);
  if (args[0] === "network" && args[1] === "inspect")
    return networks.has(args[2]) ? ok() : fail("no such network");
  if (args[0] === "volume" && args[1] === "ls")
    return ok(
      [...volumes]
        .filter(([, v]) => v.project === value)
        .map(([n, v]) => `${n}\t${label("com.docker.compose.volume", v.key)}`)
        .join("\n"),
    );
  if (args[0] === "volume" && args[1] === "inspect")
    return volumes.has(args.at(-1)!)
      ? ok("2026-01-01T00:00:00Z")
      : fail("Error: no such volume");
  if (args[0] === "inspect") {
    if (args.includes("{{.State.Running}}")) return ok("true");
    return ok("{}");
  }
  return ok();
}

function stack(name: string, routes = { app: "web:80" }): StackConfig {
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
  name = "shop",
  extra: Partial<EdgeConfig> = {},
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
    stacks: { [name]: stack(name) },
    workspace,
  };
}

const up = (
  ctx: StackContext,
  name = "shop",
  useVolumesOf?: string,
  lines: string[] = [],
) =>
  stackUp(ctx, ctx.stacks[name], {
    useVolumesOf,
    onLine: (l) => lines.push(l),
  });

const projects = (...names: string[]) =>
  fs.writeFileSync(
    path.join(tmp, "root", "config", "local", "workspaces.yml"),
    yaml.stringify({
      workspaces: Object.fromEntries(names.map((n) => [n, { services: {} }])),
    }),
  );

const routes = () => fs.readdirSync(path.join(stateDir, "dynamic")).sort();

const snapshot = () =>
  JSON.stringify([[...boxes], [...networks], [...volumes], routes()]);

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code;
  }
  return null;
};

const volumeOf = (project: string) => boxes.get(`${project}-web-1`)?.volume;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-takeover-"));
  stateDir = path.join(tmp, "edge");
  fs.mkdirSync(path.join(stateDir, "dynamic"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "repo"));
  fs.mkdirSync(path.join(tmp, "root", "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "root", "den.yml"), "{}\n");
  declare("shop");
  process.env.DEN_HOME = path.join(tmp, "home");
  process.env.DEN_ROOT = path.join(tmp, "root");
  boxes = new Map();
  networks = new Map();
  volumes = new Map();
  declared = ["data"];
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation((...a: unknown[]) =>
    docker(a[1] as string[]),
  );
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  for (const [key, value] of [
    ["DEN_HOME", saved.home],
    ["DEN_ROOT", saved.root],
  ] as const)
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const bare = (workspace: string, name = "shop") => {
  const ctx = context(workspace, name);
  ctx.stacks[name].routes = {};
  return ctx;
};

function declare(...names: string[]): void {
  fs.writeFileSync(
    path.join(tmp, "root", "config", "den.yml"),
    yaml.stringify({
      stacks: Object.fromEntries(names.map((n) => [n, { repo: n }])),
    }),
  );
}

function renamed(make: (w: string) => StackContext = context): void {
  projects("shop-old");
  up(make("shop-old"));
  volumes.get("shop-shop-old_data")!.data = "row-1";
  projects("shop-new");
}

const vol = (project: string, key = "data") =>
  volumes.set(`${project}_${key}`, { project, key, data: project });

const downOld = (old: string, name = "shop") =>
  downOldProject(
    takeoverTarget(context(old, name), stack(name)),
    old,
    () => undefined,
  );

const down = (ctx: StackContext, name = "shop") =>
  stackDown(ctx, ctx.stacks[name]);

const env = <T>(namespace: string, fn: () => T): T => {
  process.env.DEN_STACK_WORKSPACE = namespace;
  try {
    return fn();
  } finally {
    delete process.env.DEN_STACK_WORKSPACE;
  }
};

const withDatabase = (ctx: StackContext) => {
  ctx.stacks.shop.database = {
    service: "web",
    stamp: ["s"],
    known: { service: "web", run: ["k"] },
    heads: { service: "web", run: ["h"] },
  };
  return ctx;
};

const changes = () =>
  mockSpawnSync.mock.calls
    .map((c) => c[1] as string[])
    .filter(
      ([verb, sub, ...rest]) =>
        verb === "stop" ||
        verb === "rm" ||
        (verb === "network" && ["rm", "disconnect"].includes(sub)) ||
        (verb === "compose" && rest.includes("up")),
    )
    .map((args) => args.join(" "));

describe("a renamed or deleted project's leftovers (#3127)", () => {
  const goneRepo = () =>
    fs.rmSync(path.join(tmp, "repo"), { recursive: true, force: true });
  const downMark = () => path.join(stateDir, "stacks", "shop-shop", "down");

  it("takes a stack down by its Compose label when the repo folder is gone", () => {
    const ctx = context("shop");
    up(ctx);
    goneRepo();
    stackDown(ctx, ctx.stacks.shop);
    expect(boxes.has("shop-shop-web-1")).toBe(false);
    expect(fs.existsSync(downMark())).toBe(true);
  });

  it("counts a stack as down when the folder is gone and nothing has its label", () => {
    const ctx = context("shop");
    goneRepo();
    mockSpawnSync.mockClear();
    stackDown(ctx, ctx.stacks.shop);
    expect(
      mockSpawnSync.mock.calls.filter((c) =>
        (c[1] as string[]).includes("down"),
      ),
    ).toEqual([]);
    expect(fs.existsSync(downMark())).toBe(true);
  });

  it("changes nothing when the folder is gone and docker does not answer", () => {
    const ctx = context("shop");
    up(ctx);
    goneRepo();
    const before = routes();
    mockSpawnSync.mockImplementation((...a: unknown[]) => {
      const args = a[1] as string[];
      return args[0] === "ps" ? fail("no daemon") : docker(args);
    });
    expect(() => stackDown(ctx, ctx.stacks.shop)).toThrow();
    expect(routes()).toEqual(before);
    expect(fs.existsSync(downMark())).toBe(false);
  });

  it.each(["compose", "every call"])(
    "keeps the routes and the edge's networks when docker refuses the stop (%s, #3314)",
    (refused) => {
      const ctx = context("shop");
      up(ctx);
      const before = routes();
      mockSpawnSync.mockClear();
      mockSpawnSync.mockImplementation((...a: unknown[]) => {
        const args = a[1] as string[];
        return refused === "every call" ||
          (args[0] === "compose" && args.includes("down"))
          ? fail("no daemon")
          : docker(args);
      });
      expect(() => stackDown(ctx, ctx.stacks.shop)).toThrow();
      expect(routes()).toEqual(before);
      expect(fs.existsSync(downMark())).toBe(false);
      const nets = (verb: string) =>
        mockSpawnSync.mock.calls
          .map((c) => c[1] as string[])
          .filter((x) => x[0] === "network" && x[1] === verb)
          .map((x) => x.at(-2))
          .sort();
      if (refused === "compose")
        expect(nets("connect")).toEqual(nets("disconnect"));
    },
  );

  it("leaves a stack another project still holds running when one is deleted", async () => {
    const of = (denWorkspace: string): StackContext => ({
      ...context("shop"),
      denWorkspace,
      namespaceSource: "workspace",
    });
    up(of("shop"));
    jest.spyOn(workspaces, "getWorkspaceByName").mockReturnValue({} as never);
    jest
      .spyOn(stackStatus, "loadStackContext")
      .mockImplementation(() => of("storefront"));
    jest
      .spyOn(stacksConfig, "readStacks")
      .mockReturnValue({ shop: stack("shop") });
    const release = jest
      .spyOn(stackOwners, "releaseStackOwner")
      .mockReturnValue({ stop: false, remaining: ["shop"] });
    await stopProjectStacks("storefront", {
      down: async ([, ...args]) => {
        const at = args.indexOf("-w");
        await cmdStack([...args.slice(0, at), ...args.slice(at + 2)]);
        return true;
      },
      dockerAnswers: async () => true,
    });
    expect(release.mock.calls.map((c) => c[2])).toEqual(["storefront"]);
    expect(boxes.has("shop-shop-web-1")).toBe(true);
  });

  it("marks a stack down once it is stopped, and up again when started", () => {
    const ctx = context("shop");
    const mark = path.join(ctx.edge.stateDir, "stacks", "shop-shop", "down");
    up(ctx);
    expect(fs.existsSync(mark)).toBe(false);
    stackDown(ctx, ctx.stacks.shop);
    expect(fs.existsSync(mark)).toBe(true);
    up(ctx);
    expect(fs.existsSync(mark)).toBe(false);
  });

  it("refuses up and restart before anything changes, naming the old project", () => {
    renamed();
    const before = snapshot();
    mockSpawnSync.mockClear();
    let refused: { code?: string; facts?: any; message?: string } = {};
    try {
      up(context("shop-new"));
    } catch (e) {
      refused = e as typeof refused;
    }
    expect(refused.code).toBe("stack_takeover.route_held");
    expect(refused.facts.namespace).toBe("shop-old");
    expect(refused.message).toContain("shop-old");
    expect(
      code(() =>
        stackRestart(
          withDatabase(context("shop-new")),
          withDatabase(context("shop-new")).stacks.shop,
          {},
        ),
      ),
    ).toBe("stack_takeover.route_held");
    expect(changes()).toEqual([]);
    expect(snapshot()).toBe(before);
  });

  const startedBy = (slug: string) =>
    recordStackOwner(context("shop-old"), stack("shop"), slug);

  it("takes over by itself when the project that started the stack is gone", () => {
    renamed();
    startedBy("shop-old");
    const before = snapshot();
    mockSpawnSync.mockClear();
    expect(code(() => up(context("shop-new")))).toBe(
      "stack_takeover.choice_needed",
    );
    expect(changes()).toEqual([]);
    expect(snapshot()).toBe(before);
    up(context("shop-new"), "shop", "shop-old");
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
    expect(boxes.has("shop-shop-old-web-1")).toBe(false);
    expect(routes()).toEqual(["stack-shop-shop-new.yml"]);
  });

  it.each([
    ["a starter is still listed", ["shop-new"], ["shop-new"]],
    ["one of its starters is listed", ["shop-old", "shop-new"], ["shop-new"]],
    ["two listed projects have the stack", ["shop-old"], ["shop-new", "b"]],
  ])("does not take over when %s", (_, starters, listed) => {
    renamed();
    for (const slug of starters) startedBy(slug);
    projects(...listed);
    const before = snapshot();
    expect(code(() => up(context("shop-new")))).toBe(
      "stack_takeover.route_held",
    );
    expect(snapshot()).toBe(before);
  });

  it.each([
    ["stack_takeover.choice_needed", undefined, true],
    ["stack_takeover.unknown_choice", "shop-odl", false],
  ])("leaves the old stack running on %s", (expected, choice, both) => {
    renamed();
    startedBy("shop-old");
    if (both) vol("shop-shop-new");
    const before = snapshot();
    expect(code(() => up(context("shop-new"), "shop", choice))).toBe(expected);
    expect(snapshot()).toBe(before);
  });

  it("leaves the old stack running when the compose file can't be read", () => {
    renamed();
    startedBy("shop-old");
    const before = snapshot();
    mockSpawnSync.mockImplementation((...a: unknown[]) => {
      const args = a[1] as string[];
      return args.includes("config") ? fail("bad file") : docker(args);
    });
    expect(() => up(context("shop-new"))).toThrow();
    expect(snapshot()).toBe(before);
  });

  it("does not take over for a single service's start", () => {
    renamed();
    startedBy("shop-old");
    const before = snapshot();
    const ctx = context("shop-new");
    expect(code(() => stackUp(ctx, ctx.stacks.shop, { service: "web" }))).toBe(
      "stack_takeover.route_held",
    );
    expect(snapshot()).toBe(before);
  });

  it("restarts no service on a mounted volume when the saved list is gone", () => {
    renamed(bare);
    downOld("shop-old");
    up(bare("shop-new"), "shop", "shop-old");
    down(bare("shop-new"));
    projects("shop-old", "shop-new");
    up(bare("shop-old"));
    fs.rmSync(path.join(tmp, "home", "stack-volumes"), { recursive: true });
    const ctx = bare("shop-new");
    expect(code(() => stackRestartService(ctx, ctx.stacks.shop, "web"))).toBe(
      "stack_takeover.volume_in_use",
    );
  });

  it("refuses while a second old project's route file holds the routes too", () => {
    renamed();
    startedBy("shop-old");
    const dynamic = path.join(stateDir, "dynamic");
    fs.copyFileSync(
      path.join(dynamic, "stack-shop-shop-old.yml"),
      path.join(dynamic, "stack-shop-shop-two.yml"),
    );
    const before = snapshot();
    expect(code(() => up(context("shop-new")))).toBe(
      "stack_takeover.route_held",
    );
    expect(snapshot()).toBe(before);
  });

  it("says the old stack is stopped when the new one then fails to start", () => {
    renamed();
    startedBy("shop-old");
    mockSpawnSync.mockImplementation((...a: unknown[]) => {
      const args = a[1] as string[];
      return args[0] === "compose" && args.includes("up")
        ? fail("no room")
        : docker(args);
    });
    let message = "";
    try {
      up(context("shop-new"), "shop", "shop-old");
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain(`${product().cli} stack up shop`);
    expect(message).toContain('"shop-old"');
  });

  it("says which project's stack it is stopping", () => {
    renamed();
    startedBy("shop-old");
    const lines: string[] = [];
    up(context("shop-new"), "shop", "shop-old", lines);
    expect(lines.join("\n")).toContain('"shop-old"');
  });

  it("restarts no service on a volume another stack runs on", () => {
    renamed(bare);
    downOld("shop-old");
    up(bare("shop-new"), "shop", "shop-old");
    down(bare("shop-new"));
    projects("shop-old", "shop-new");
    up(bare("shop-old"));
    mockSpawnSync.mockClear();
    const ctx = bare("shop-new");
    expect(code(() => stackRestartService(ctx, ctx.stacks.shop, "web"))).toBe(
      "stack_takeover.volume_in_use",
    );
    expect(
      mockSpawnSync.mock.calls.filter((c) =>
        (c[1] as string[]).includes("restart"),
      ),
    ).toEqual([]);
  });

  const refusesToTakeOver = () => {
    renamed();
    startedBy("shop-old");
    const before = snapshot();
    expect(code(() => up(context("shop-new")))).toBe(
      "stack_takeover.route_held",
    );
    expect(snapshot()).toBe(before);
  };

  it("does not take over a project the configuration still declares", () => {
    jest.spyOn(denConfig, "readWorkspaceBlueprints").mockReturnValue({
      shape: "multi",
      workspaces: [{ name: "shop-old" }],
    } as ReturnType<typeof denConfig.readWorkspaceBlueprints>);
    refusesToTakeOver();
  });

  it("does not take over while the configuration can't be read", () => {
    jest.spyOn(denConfig, "readWorkspaceBlueprints").mockImplementation(() => {
      throw new Error("unreadable");
    });
    refusesToTakeOver();
  });

  it("does not take over while a project's manifest can't be read", () => {
    jest
      .spyOn(workspaces, "getWorkspaceByName")
      .mockReturnValue({ name: "shop-new", config: {} } as ReturnType<
        typeof workspaces.getWorkspaceByName
      >);
    jest
      .spyOn(workspaces, "listWorkspaceServices")
      .mockReturnValue([{ repoPath: "/x" }] as ReturnType<
        typeof workspaces.listWorkspaceServices
      >);
    jest
      .spyOn(manifests, "loadManifest")
      .mockReturnValue({ manifest: null, error: "unreadable" } as ReturnType<
        typeof manifests.loadManifest
      >);
    refusesToTakeOver();
  });

  it("after down of the old name, keeps the old data through up, restart, down and up", () => {
    renamed();
    downOld("shop-old");
    expect(routes()).toEqual([]);
    expect(boxes.size).toBe(0);
    expect(networks.size).toBe(0);
    const lines: string[] = [];
    expect(code(() => up(context("shop-new")))).toBe(
      "stack_takeover.choice_needed",
    );
    up(context("shop-new"), "shop", "shop-old", lines);
    expect(lines.join("\n")).toContain("shop-shop-old_data");
    const used = () => volumeOf("shop-shop-new");
    expect(used()).toBe("shop-shop-old_data");
    stackRestart(context("shop-new"), stack("shop"), {});
    expect(used()).toBe("shop-shop-old_data");
    down(context("shop-new"));
    up(context("shop-new"));
    expect(used()).toBe("shop-shop-old_data");
    expect(volumes.has("shop-shop-new_data")).toBe(false);
  });

  it("frees the reported state: only the old route file, claim and volume are left", () => {
    renamed();
    boxes.clear();
    networks.clear();
    const claim = path.join(stateDir, "claims", "shop.json");
    expect(fs.existsSync(claim)).toBe(true);
    const before = snapshot();
    expect(code(() => up(context("shop-new")))).toBe(
      "stack_takeover.route_held",
    );
    expect(snapshot()).toBe(before);
    downOld("shop-old");
    expect(routes()).toEqual([]);
    expect(fs.existsSync(claim)).toBe(false);
    up(context("shop-new"), "shop", "shop-old");
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
    expect(volumes.get("shop-shop-old_data")!.data).toBe("row-1");
  });

  it("detaches the edge from the old network and removes it", () => {
    renamed();
    boxes.clear();
    mockSpawnSync.mockClear();
    downOld("shop-old");
    expect(changes()).toEqual([
      "network disconnect shop-shop-old_default acme-edge",
      "network rm shop-shop-old_default",
    ]);
    expect(networks.size).toBe(0);
  });

  it("runs down twice, and again when only the network is left", () => {
    renamed();
    downOld("shop-old");
    downOld("shop-old");
    networks.set("shop-shop-old_default", "shop-shop-old");
    downOld("shop-old");
    expect(networks.size).toBe(0);
    up(context("shop-new"), "shop", "shop-old");
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
  });

  it("asks when more than one listed project could own the old data", () => {
    renamed(bare);
    downOld("shop-old");
    projects("shop-new", "other");
    const before = snapshot();
    expect(code(() => up(bare("other")))).toBe("stack_takeover.choice_needed");
    expect(snapshot()).toBe(before);
    up(bare("other"), "shop", "other");
    expect(volumeOf("shop-other")).toBe("shop-other_data");
    down(bare("other"));
    expect(code(() => up(bare("shop-new")))).toBe(
      "stack_takeover.choice_needed",
    );
    up(bare("shop-new"), "shop", "shop-old");
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
  });

  it("asks when another project uses the old data, also after down ran twice", () => {
    renamed(bare);
    downOld("shop-old");
    up(bare("shop-new"), "shop", "shop-old");
    down(bare("shop-new"));
    downOld("shop-old");
    projects("other");
    expect(code(() => up(bare("other")))).toBe("stack_takeover.choice_needed");
  });

  it("honours a choice of the project just renamed, after a second rename", () => {
    renamed(bare);
    downOld("shop-old");
    up(bare("shop-new"), "shop", "shop-old");
    projects("third");
    downOld("shop-new");
    expect(code(() => up(bare("third")))).toBe("stack_takeover.choice_needed");
    up(bare("third"), "shop", "shop-new");
    expect(volumeOf("shop-third")).toBe("shop-shop-old_data");
    up(bare("third"));
    expect(volumeOf("shop-third")).toBe("shop-shop-old_data");
  });

  it("needs no projects list again once a project has its data", () => {
    renamed(bare);
    downOld("shop-old");
    up(bare("shop-new"), "shop", "shop-old");
    fs.writeFileSync(
      path.join(tmp, "root", "config", "local", "workspaces.yml"),
      "",
    );
    up(bare("shop-new"));
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
  });

  it("starts despite a damaged saved list of an unrelated old project", () => {
    renamed(bare);
    const map = path.join(tmp, "home", "stack-volumes", "shop-shop-old.json");
    fs.mkdirSync(path.dirname(map), { recursive: true });
    fs.writeFileSync(map, "{");
    up(bare("shop-new"));
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-new_data");
  });

  it("starts beside an exited helper on the kept volume", () => {
    renamed(bare);
    downOld("shop-old");
    boxes.set("pg-backup", {
      project: "",
      owner: "",
      files: "",
      network: "bridge",
      volume: "shop-shop-old_data",
      running: false,
    });
    up(bare("shop-new"), "shop", "shop-old");
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
  });

  it("takes --use-volumes-of on up only", async () => {
    await expect(
      cmdStack(["restart", "shop", "--use-volumes-of", "shop-old"]),
    ).rejects.toThrow();
    await expect(
      cmdStack(["up", "shop", "--service", "web", "--use-volumes-of", "a"]),
    ).rejects.toThrow();
  });

  it("asks when both have data after down, and saves the choice", () => {
    renamed();
    vol("shop-shop-new");
    downOld("shop-old");
    const before = snapshot();
    expect(code(() => up(context("shop-new")))).toBe(
      "stack_takeover.choice_needed",
    );
    expect(snapshot()).toBe(before);
    up(context("shop-new"), "shop", "shop-old");
    up(context("shop-new"));
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
    up(context("shop-new"), "shop", "shop-new");
    up(context("shop-new"));
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-new_data");
    expect(code(() => up(context("shop-new"), "shop", "other"))).toBe(
      "stack_takeover.unknown_choice",
    );
  });

  it("restarts one service without asking which data to keep", () => {
    renamed(bare);
    downOld("shop-old");
    vol("shop-shop-new");
    expect(code(() => up(bare("shop-new")))).toBe(
      "stack_takeover.choice_needed",
    );
    expect(
      code(() =>
        stackRestartService(
          bare("shop-new"),
          bare("shop-new").stacks.shop,
          "web",
        ),
      ),
    ).toBeNull();
  });

  it("names the config it can't read", () => {
    renamed();
    fs.writeFileSync(
      path.join(tmp, "root", "config", "den.yml"),
      "stacks:\n  shop: {}\n",
    );
    let facts: { what?: string } = {};
    try {
      downOld("shop-old");
    } catch (e) {
      facts = (e as { facts: typeof facts }).facts;
    }
    expect(facts.what).toContain("shop-new");
  });

  it("takes a chosen old volume even if its name later reads two ways", () => {
    declare("a");
    declared = ["data"];
    projects("b-c");
    up(bare("b-c", "a"), "a");
    projects("x");
    downOld("b-c", "a");
    declare("a", "a-b");
    expect(code(() => up(bare("x", "a"), "a", "b-c"))).toBeNull();
    expect(volumeOf("a-x")).toBe("a-b-c_data");
  });

  it("starts on its own data and names the old volume when nothing clashes", () => {
    renamed(bare);
    const lines: string[] = [];
    up(bare("shop-new"), "shop", undefined, lines);
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-new_data");
    expect(lines.join("\n")).toContain("--use-volumes-of shop-old");
    expect(boxes.has("shop-shop-old-web-1")).toBe(true);
  });

  it("never opens one volume from two containers, database check included", () => {
    renamed(bare);
    mockSpawnSync.mockClear();
    expect(
      code(() => up(withDatabase(bare("shop-new")), "shop", "shop-old")),
    ).toBe("stack_takeover.volume_in_use");
    expect(changes()).toEqual([]);
  });

  it("runs the database check on the kept volume on a first restart", () => {
    renamed(bare);
    downOld("shop-old");
    mockSpawnSync.mockClear();
    up(bare("shop-new"), "shop", "shop-old");
    down(bare("shop-new"));
    const ctx = withDatabase(bare("shop-new"));
    code(() => stackRestart(ctx, ctx.stacks.shop, {}));
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
    expect(volumes.has("shop-shop-new_data")).toBe(false);
  });

  it.each([
    [
      "a running pr-12 beside a running project",
      () => {
        up(bare("shop-new"));
        env("pr-12", () => up(bare("pr-12")));
      },
    ],
    ["a running pr-12", () => env("pr-12", () => up(bare("pr-12")))],
    [
      "a pr-12 that was put down",
      () =>
        env("pr-12", () => {
          up(context("pr-12"));
          down(context("pr-12"));
        }),
    ],
    [
      "a main stack after the project was put down",
      () => {
        up(context("shop-new"));
        down(context("shop-new"));
        up(context("main"));
        down(context("main"));
      },
    ],
    ["a running main stack", () => up(bare("main"))],
  ])("starts on its own data beside %s", (_, before) => {
    projects("shop-new");
    before();
    const others = [...boxes.keys()].filter((n) => n !== "shop-shop-new-web-1");
    up(bare("shop-new"));
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-new_data");
    for (const other of others) expect(boxes.get(other)?.running).toBe(true);
  });

  it("starts while another stack that never kept its volume mounts it", () => {
    projects("shop-new");
    up(context("shop-new"));
    boxes.set("backup-shop-web-1", {
      project: "backup-shop",
      owner: "abcd",
      files: "",
      network: "bridge",
      volume: "shop-shop-new_data",
      running: true,
    });
    expect(code(() => up(context("shop-new")))).toBeNull();
  });

  it("refuses the own name while another project runs on its volume", () => {
    renamed(bare);
    downOld("shop-old");
    up(bare("shop-new"), "shop", "shop-old");
    projects("shop-new", "shop-old");
    expect(code(() => up(bare("shop-old")))).toBe(
      "stack_takeover.volume_in_use",
    );
  });

  it("refuses down for a listed project, foreign containers and another Den's file", () => {
    renamed();
    expect(code(() => downOld("shop-new"))).toBe(
      "stack_takeover.project_listed",
    );
    const file = path.join(stateDir, "dynamic", "stack-shop-shop-old.yml");
    const box = boxes.get("shop-shop-old-web-1")!;
    const owner = box.owner;
    Object.assign(box, { owner: "0000", files: "/elsewhere/compose.yml" });
    expect(code(() => downOld("shop-old"))).toBe(
      "stack_takeover.foreign_containers",
    );
    box.owner = owner;
    fs.writeFileSync(
      file,
      `# den-claim: {"id":"0000","stack":"shop"}\n${fs.readFileSync(file, "utf-8")}`,
    );
    const before = snapshot();
    expect(code(() => downOld("shop-old"))).toBe("stack_takeover.not_ours");
    expect(snapshot()).toBe(before);
  });

  it("counts a container with no owner label from elsewhere as not ours", () => {
    renamed();
    Object.assign(boxes.get("shop-shop-old-web-1")!, {
      owner: "",
      files: "/elsewhere/compose.yml",
    });
    const before = snapshot();
    expect(code(() => downOld("shop-old"))).toBe(
      "stack_takeover.foreign_containers",
    );
    expect(snapshot()).toBe(before);
  });

  it("refuses down when the route file names hosts of something else", () => {
    renamed();
    const file = path.join(stateDir, "dynamic", "stack-shop-shop-old.yml");
    const text = fs.readFileSync(file, "utf-8");
    fs.writeFileSync(file, text.replaceAll("app.shop.", "app.else."));
    const before = snapshot();
    expect(code(() => downOld("shop-old"))).toBe("stack_takeover.not_ours");
    expect(snapshot()).toBe(before);
  });

  it("asks when two old projects each left a volume", () => {
    projects("shop-one");
    up(bare("shop-one"));
    projects("shop-two");
    up(bare("shop-two"));
    projects("third");
    downOld("shop-one");
    downOld("shop-two");
    expect(code(() => up(bare("third")))).toBe(
      "stack_takeover.two_old_volumes",
    );
    expect(boxes.size).toBe(0);
  });

  it.each(["", "workspaces:\n  - x\n"])(
    "removes nothing when the projects file reads as %j",
    (text) => {
      renamed();
      fs.writeFileSync(
        path.join(tmp, "root", "config", "local", "workspaces.yml"),
        text,
      );
      const before = snapshot();
      expect(code(() => downOld("shop-old"))).toBe(
        "stack_takeover.unknown_projects",
      );
      expect(snapshot()).toBe(before);
    },
  );

  it("never touches a live a-b, and refuses a name that reads two ways", () => {
    declare("a", "a-b");
    declared = [];
    projects("c");
    up(context("c", "a-b"), "a-b");
    expect(code(() => downOld("b-c", "a"))).toBe(
      "stack_takeover.project_listed",
    );
    expect(boxes.has("a-b-c-web-1")).toBe(true);
    projects("x");
    expect(code(() => downOld("b-c", "a"))).toBe(
      "stack_takeover.ambiguous_name",
    );
    expect(boxes.has("a-b-c-web-1")).toBe(true);
  });
});

describe("a kept volume after a rename (#3127)", () => {
  const map = () =>
    path.join(tmp, "home", "stack-volumes", "shop-shop-new.json");
  const kept = () => {
    renamed(bare);
    downOld("shop-old");
    up(bare("shop-new"), "shop", "shop-old");
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
    expect(fs.existsSync(map())).toBe(true);
  };
  it("changes nothing when the saved list is gone", () => {
    kept();
    fs.rmSync(path.join(tmp, "home", "stack-volumes"), { recursive: true });
    const b = snapshot();
    expect(code(() => up(bare("shop-new")))).toBe(
      "stack_takeover.map_unreadable",
    );
    expect(snapshot()).toBe(b);
  });
  it("changes nothing when the saved list is damaged", () => {
    kept();
    fs.writeFileSync(map(), "{");
    const b = snapshot();
    expect(code(() => up(bare("shop-new")))).toBe(
      "stack_takeover.map_unreadable",
    );
    expect(
      code(() =>
        stackRestart(bare("shop-new"), bare("shop-new").stacks.shop, {}),
      ),
    ).toBe("stack_takeover.map_unreadable");
    expect(snapshot()).toBe(b);
  });
  it("takes an explicit choice over the kept volume", () => {
    projects("shop-two");
    up(bare("shop-two"));
    kept();
    downOld("shop-two");
    up(bare("shop-new"), "shop", "shop-two");
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-two_data");
    up(bare("shop-new"));
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-two_data");
  });
  it("changes nothing when the kept volume is gone", () => {
    kept();
    volumes.delete("shop-shop-old_data");
    const b = snapshot();
    expect(code(() => up(bare("shop-new")))).toBe(
      "stack_takeover.volume_missing",
    );
    expect(
      code(() =>
        stackRestart(bare("shop-new"), bare("shop-new").stacks.shop, {}),
      ),
    ).toBe("stack_takeover.volume_missing");
    expect(snapshot()).toBe(b);
  });
  it("leaves the data of a project that is listed again", () => {
    renamed(bare);
    downOld("shop-old");
    projects("shop-old", "shop-new");
    up(bare("shop-new"));
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-new_data");
  });
});

describe("a gone project's data goes nowhere without a question (#3258)", () => {
  const ran = (make: (w: string) => StackContext, ...also: string[]) => {
    projects("shop-a", ...also);
    up(make("shop-a"));
    volumes.get("shop-shop-a_data")!.data = "row-a";
  };

  const asks = (fn: () => unknown, ...olds: string[]) => {
    const before = snapshot();
    mockSpawnSync.mockClear();
    let error: { code?: string; message?: string } = {};
    try {
      fn();
    } catch (e) {
      error = e as typeof error;
    }
    expect(error.code).toBe(
      olds.length > 1
        ? "stack_takeover.two_old_volumes"
        : "stack_takeover.choice_needed",
    );
    for (const name of [...olds, "shop-b"])
      expect(error.message).toContain(
        `stack up shop -w shop-b --use-volumes-of ${name}\``,
      );
    expect(changes()).toEqual([]);
    expect(snapshot()).toBe(before);
    expect(volumes.get("shop-shop-a_data")!.data).toBe("row-a");
  };

  const gone = (...left: string[]) => {
    projects(...left);
    downOld("shop-a");
  };

  it.each([
    [
      "listed beside it, deleted then down",
      bare,
      ["shop-b"],
      () => gone("shop-b"),
    ],
    [
      "listed beside it, down, deleted, down again",
      bare,
      ["shop-b"],
      () => {
        down(bare("shop-a"));
        gone("shop-b");
      },
    ],
    [
      "deleted while it runs, with routes",
      context,
      ["shop-b"],
      () => gone("shop-b"),
    ],
    [
      "made only after the delete",
      bare,
      [],
      () => {
        gone();
        projects("shop-b");
      },
    ],
  ])("asks a project %s", (_, make, also, order) => {
    ran(make, ...also);
    order();
    asks(() => up(make("shop-b")), "shop-a");
    up(make("shop-b"), "shop", "shop-a");
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-a_data");
    up(make("shop-b"));
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-a_data");
  });

  it("remembers that the project chose its own data", () => {
    ran(bare, "shop-b", "shop-c");
    gone("shop-b", "shop-c");
    up(bare("shop-b"), "shop", "shop-b");
    projects("shop-b");
    const lines: string[] = [];
    up(bare("shop-b"), "shop", undefined, lines);
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-b_data");
    expect(lines.join("\n")).toContain(
      `stack up shop -w shop-b --use-volumes-of ${"shop-a"}`,
    );
  });

  it("asks a project on its own data once after its stack down", () => {
    projects("shop-a", "shop-b");
    up(bare("shop-b"));
    down(bare("shop-b"));
    up(bare("shop-a"));
    volumes.get("shop-shop-a_data")!.data = "row-a";
    gone("shop-b");
    asks(() => up(bare("shop-b")), "shop-a");
    up(bare("shop-b"), "shop", "shop-b");
    down(bare("shop-b"));
    up(bare("shop-b"));
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-b_data");
  });

  it("leaves a running project running when its restart is refused", () => {
    projects("shop-a", "shop-b");
    up(bare("shop-b"));
    up(bare("shop-a"));
    volumes.get("shop-shop-a_data")!.data = "row-a";
    gone("shop-b");
    asks(
      () => stackRestart(bare("shop-b"), bare("shop-b").stacks.shop, {}),
      "shop-a",
    );
    expect(boxes.get("shop-shop-b-web-1")?.running).toBe(true);
  });

  it("starts a third project on new data once another has taken it", () => {
    ran(bare, "shop-b");
    gone("shop-b");
    up(bare("shop-b"), "shop", "shop-a");
    projects("shop-b", "shop-c");
    up(bare("shop-c"));
    expect(volumeOf("shop-shop-c")).toBe("shop-shop-c_data");
  });

  it("names every gone project that left data", () => {
    ran(bare, "shop-d");
    up(bare("shop-d"));
    gone();
    downOld("shop-d");
    projects("shop-b");
    asks(() => up(bare("shop-b")), "shop-a", "shop-d");
  });

  it("does not ask after a takeover that saved no choice", () => {
    ran(bare, "shop-b");
    gone("shop-b");
    const dir = path.join(tmp, "home", "stack-volumes");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "shop-shop-b.json"),
      JSON.stringify({ volumes: { data: "shop-shop-a_data" } }),
    );
    up(bare("shop-b"));
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-a_data");
  });

  it("does not offer the data of a project that is listed again", () => {
    ran(bare, "shop-b");
    gone("shop-b");
    projects("shop-a", "shop-b");
    up(bare("shop-b"));
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-b_data");
  });

  it.each<["empty" | "existing", boolean]>([
    ["empty", false],
    ["existing", true],
  ])("says what the other choice starts: %s", (words, own) => {
    ran(bare, "shop-b");
    if (own) vol("shop-shop-b");
    gone("shop-b");
    let message = "";
    try {
      up(bare("shop-b"));
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain(`${OWN_DATA[words]}: \``);
    expect(message).toContain(
      words === "empty" ? "new, empty data: `" : "this project's own data: `",
    );
  });

  it("neither asks about nor offers a volume someone removed", () => {
    ran(bare, "shop-b");
    gone("shop-b");
    volumes.delete("shop-shop-a_data");
    const lines: string[] = [];
    up(bare("shop-b"), "shop", undefined, lines);
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-b_data");
    expect(lines.join("\n")).not.toContain("shop-shop-a_data");
  });

  it("names the project, not its stack namespace, after -w", () => {
    ran(bare, "shop-b");
    gone("shop-b");
    const ctx = { ...bare("webns"), denWorkspace: "web" };
    let message = "";
    try {
      up(ctx);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("stack up shop -w web --use-volumes-of shop-a`");
    expect(message).toContain("stack up shop -w web --use-volumes-of webns`");
    up(ctx, "shop", "shop-a");
    expect(volumeOf("shop-webns")).toBe("shop-shop-a_data");
  });
});

describe("what Den asks before it starts anything (#3258)", () => {
  const two = (workspace: string): StackContext => {
    const ctx = bare(workspace);
    ctx.stacks.cart = { ...stack("cart"), routes: {} };
    return ctx;
  };

  const leftData = () => {
    declare("shop", "cart");
    projects("shop-a", "shop-b");
    up(two("shop-a"), "cart");
    up(two("shop-b"), "shop");
    projects("shop-b");
    downOld("shop-a", "cart");
    jest.spyOn(stackStatus, "loadStackContext").mockReturnValue(two("shop-b"));
    jest.spyOn(edgeRuntime, "edgeUp").mockResolvedValue(undefined as never);
  };

  it.each(["up", "restart"])(
    "changes no stack on %s when a later one has a question",
    async (verb) => {
      leftData();
      const before = snapshot();
      mockSpawnSync.mockClear();
      await expect(cmdStack([verb, "shop", "cart"])).rejects.toMatchObject({
        code: "stack_takeover.choice_needed",
      });
      expect(changes()).toEqual([]);
      expect(snapshot()).toBe(before);
    },
  );

  it("leaves -w naming the namespace when Den has no project name", () => {
    projects("shop-a", "shop-b");
    up(bare("shop-a"));
    projects("shop-b");
    downOld("shop-a");
    let message = "";
    try {
      up({ ...bare("shop-b"), denWorkspace: "" });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain(`-w ${"shop-b"} --use-volumes-of shop-a\``);
  });

  it("asks a new project that took the name of a deleted one", () => {
    declare("shop");
    projects("shop-a", "shop-b");
    up(bare("shop-a"));
    volumes.get("shop-shop-a_data")!.data = "row-a";
    projects("shop-b");
    downOld("shop-a");
    up(bare("shop-b"), "shop", "shop-a");
    down(bare("shop-b"));
    const retired = retireChoicesAfter("shop-b");
    projects();
    retired();
    projects("shop-b");
    const before = snapshot();
    expect(code(() => up(bare("shop-b")))).toBe("stack_takeover.choice_needed");
    expect(snapshot()).toBe(before);
    up(bare("shop-b"), "shop", "shop-b");
    up(bare("shop-b"));
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-b_data");
    expect(volumes.get("shop-shop-a_data")!.data).toBe("row-a");
  });

  it("names no old volume that only a saved list still knows", () => {
    projects("shop-a", "shop-b");
    up(bare("shop-a"));
    const dir = path.join(tmp, "home", "stack-volumes");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "shop-shop-a.json"),
      JSON.stringify({ volumes: { data: "shop-removed_data" } }),
    );
    projects("shop-b");
    downOld("shop-a");
    const lines: string[] = [];
    up(bare("shop-b"), "shop", "shop-b", lines);
    expect(lines.join("\n")).not.toContain("shop-removed_data");
  });

  const deleteProject = (
    gone: string,
    goneConfig: object,
    rest: Record<string, object>,
  ) => {
    const write = (all: Record<string, object>) =>
      jest.spyOn(workspaces, "readWorkspacesFile").mockReturnValue({
        workspaces: Object.fromEntries(
          Object.entries(all).map(([k, c]) => [k, { services: {}, ...c }]),
        ),
      } as never);
    write({ [gone]: goneConfig, ...rest });
    const retired = retireChoicesAfter(gone);
    write(rest);
    retired();
  };

  it("keeps a kept project's choice when a file name reads as two projects", () => {
    declare("web", "web-old");
    const dir = path.join(tmp, "home", "stack-volumes");
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ["web-old-shop", "web-old-old-shop", "web-old-shop-x"])
      fs.writeFileSync(
        path.join(dir, `${f}.json`),
        JSON.stringify({ volumes: {}, chosen: f }),
      );
    deleteProject("old-shop", {}, { shop: {} });
    const retired = (f: string) =>
      JSON.parse(fs.readFileSync(path.join(dir, `${f}.json`), "utf-8"))
        .retired === true;
    expect(retired("web-old-shop")).toBe(false);
    expect(retired("web-old-old-shop")).toBe(true);
    expect(retired("web-old-shop-x")).toBe(false);
  });

  it("retires the choices of a deleted project whose stack namespace differs from its name", () => {
    declare("web");
    const dir = path.join(tmp, "home", "stack-volumes");
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ["web-gone-ns", "web-kept"])
      fs.writeFileSync(
        path.join(dir, `${f}.json`),
        JSON.stringify({ volumes: {}, chosen: f }),
      );
    deleteProject("gone", { stack_namespace: "gone-ns" }, { kept: {} });
    const retired = (f: string) =>
      JSON.parse(fs.readFileSync(path.join(dir, `${f}.json`), "utf-8"))
        .retired === true;
    expect(retired("web-gone-ns")).toBe(true);
    expect(retired("web-kept")).toBe(false);
  });

  it("retires the choices of a deleted project whose stack its repo manifest declares", () => {
    const dir = path.join(tmp, "home", "stack-volumes");
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ["web-gone", "web-kept"])
      fs.writeFileSync(
        path.join(dir, `${f}.json`),
        JSON.stringify({ volumes: {}, chosen: f }),
      );
    jest
      .spyOn(stacksConfig, "readManifestStacks")
      .mockImplementation((workspace) =>
        workspace === "gone" ? ({ web: stack("web") } as never) : {},
      );
    deleteProject("gone", {}, { kept: {} });
    const retired = (f: string) =>
      JSON.parse(fs.readFileSync(path.join(dir, `${f}.json`), "utf-8"))
        .retired === true;
    expect(retired("web-gone")).toBe(true);
    expect(retired("web-kept")).toBe(false);
  });

  it("answers both stacks' questions with one --use-volumes-of", async () => {
    declare("shop", "cart");
    projects("shop-a", "shop-b");
    up(two("shop-a"), "shop");
    up(two("shop-a"), "cart");
    projects("shop-b");
    downOld("shop-a", "shop");
    downOld("shop-a", "cart");
    jest.spyOn(stackStatus, "loadStackContext").mockReturnValue(two("shop-b"));
    jest.spyOn(edgeRuntime, "edgeUp").mockResolvedValue(undefined as never);
    await cmdStack(["up", "shop", "cart", "--use-volumes-of", "shop-a"]);
    expect(volumeOf("shop-shop-b")).toBe("shop-shop-a_data");
    expect(volumeOf("cart-shop-b")).toBe("cart-shop-a_data");
  });

  it("starts clean when a retired choice leaves no question and the map names an old volume", () => {
    projects("shop-a", "shop-b");
    up(bare("shop-a"));
    projects("shop-b");
    downOld("shop-a");
    up(bare("shop-b"), "shop", "shop-a");
    const dir = path.join(tmp, "home", "stack-volumes");
    fs.writeFileSync(
      path.join(dir, "shop-shop-b.json"),
      JSON.stringify({ volumes: {}, retired: true }),
    );
    fs.rmSync(path.join(dir, "released"), { recursive: true, force: true });
    expect(code(() => up(bare("shop-b")))).toBeNull();
  });

  it("keeps the choice of a listed project whose name ends in a deleted one's", () => {
    declare("db");
    const dir = path.join(tmp, "home", "stack-volumes");
    fs.mkdirSync(dir, { recursive: true });
    for (const f of ["db-old-shop", "db-shop"])
      fs.writeFileSync(
        path.join(dir, `${f}.json`),
        JSON.stringify({ volumes: {}, chosen: f }),
      );
    deleteProject("shop", {}, { "old-shop": {} });
    const retired = (f: string) =>
      JSON.parse(fs.readFileSync(path.join(dir, `${f}.json`), "utf-8"))
        .retired === true;
    expect(retired("db-old-shop")).toBe(false);
    expect(retired("db-shop")).toBe(true);
  });
});

describe("who the shared edge says holds a stack's routes (#3127)", () => {
  const HOST = "app.shop.acme.test";

  const shared = (
    holders: () => Promise<object[]>,
    edge: Partial<EdgeConfig> = {},
  ) => {
    renamed();
    fs.rmSync(path.join(stateDir, "dynamic", "stack-shop-shop-old.yml"));
    jest.spyOn(serverRoutes, "stackServer").mockResolvedValue({
      container: "den-edge",
      pending: new Map(),
      flush: async () => [],
      remove: async () => [],
      holders,
    } as never);
    const ctx = context("shop-new", "shop", edge);
    jest.spyOn(stackStatus, "loadStackContext").mockReturnValue(ctx);
    mockSpawnSync.mockClear();
  };

  const refusal = async (verb: string, ...more: string[]) => {
    const before = snapshot();
    const e = (await cmdStack([verb, "shop", ...more]).then(
      () => null,
      (x: unknown) => x,
    )) as { code?: string; message: string } | null;
    expect(changes()).toEqual([]);
    expect(snapshot()).toBe(before);
    return e!;
  };

  it.each(["up", "restart"])(
    "starts nothing on %s when another project holds them",
    async (verb) => {
      shared(async () => [
        { host: HOST, owner: thisDen().id, set: "shop-shop-old" },
      ]);
      const e = await refusal(verb);
      expect(e.code).toBe("stack_takeover.route_held");
      expect(e.message).toContain(`stack down shop -w ${"shop-old"}\``);
    },
  );

  it("gets the old data once the old stack is taken down", async () => {
    shared(async () => []);
    downOld("shop-old");
    await cmdStack(["up", "shop", "--use-volumes-of", "shop-old"]);
    expect(volumeOf("shop-shop-new")).toBe("shop-shop-old_data");
  });

  it("starts nothing when another Den holds them", async () => {
    shared(async () => [{ host: HOST, owner: "other", set: "shop-shop-new" }]);
    expect((await refusal("up")).code).toBe("stack_takeover.route_held");
  });

  it("starts nothing when the shared edge can't say who holds them", async () => {
    shared(async () => {
      throw new Error("no answer");
    });
    expect((await refusal("up")).code).toBe("stack_takeover.route_unknown");
  });

  it.each([
    ["an alias domain", { aliases: ["alt.test"] }, "app.shop.alt.test"],
    ["a mixed-case domain", { domain: "Acme.Test" }, "app.shop.acme.test"],
  ])(
    "starts nothing when another project holds the route under %s",
    async (_, edge, host) => {
      shared(
        async () => [{ host, owner: thisDen().id, set: "shop-shop-old" }],
        edge,
      );
      expect((await refusal("up")).code).toBe("stack_takeover.route_held");
    },
  );

  it("starts nothing for one service when another project holds the routes", async () => {
    shared(async () => [
      { host: HOST, owner: thisDen().id, set: "shop-shop-old" },
    ]);
    expect((await refusal("up", "--service", "web")).code).toBe(
      "stack_takeover.route_held",
    );
  });
});

describe("what the takeover says and checks (#3127)", () => {
  it("does not say nothing was changed after a docker call fails", () => {
    renamed();
    mockSpawnSync.mockImplementation((...a: unknown[]) => {
      const args = a[1] as string[];
      return args[0] === "stop" ? fail("daemon gone") : docker(args);
    });
    let error: { code?: string; message: string } = { message: "" };
    try {
      downOld("shop-old");
    } catch (e) {
      error = e as typeof error;
    }
    const unchanged = ["Nothing", "was", "changed"].join(" ");
    expect(error.code).toBe("stack_takeover.docker");
    expect(error.message.includes(unchanged)).toBe(false);
  });

  it("still checks how a name reads when a record of another project is released", () => {
    declare("a");
    declared = ["data"];
    projects("b-c", "q-r");
    up(bare("b-c", "a"), "a");
    up(bare("q-r", "a"), "a");
    projects("x");
    downOld("b-c", "a");
    boxes.delete("a-q-r-web-1");
    declare("a", "a-q");
    expect(code(() => up(bare("x", "a"), "a", "q-r"))).toBe(
      "stack_takeover.ambiguous_name",
    );
  });
});
