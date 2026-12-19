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
  stackUp,
  takeoverTarget,
  type StackContext,
} from "../../../src/projects/stacks/runtime.js";
import { downOldProject } from "../../../src/projects/stacks/takeover.js";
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
            return `${name}\t${b.owner}\t${b.files}`;
          if (format.startsWith("{{.Names}}")) return `${name}\t${b.project}`;
          return b.project;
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
        .map(([n, v]) => `${n}\t${v.key}`)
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
  name = "compass",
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
  name = "compass",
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

function renamed(extra: Partial<EdgeConfig> = {}): void {
  projects("compass-den");
  up(context("compass-den", "compass", extra));
  volumes.get("compass-compass-den_data")!.data = "row-1";
  projects("compass");
}

describe("a renamed or deleted project's leftovers (#3127)", () => {
  it("takes over on up, keeps the old data through up, restart and down, and leaves one route file", () => {
    renamed();
    const lines: string[] = [];
    up(context("compass"), "compass", undefined, lines);
    expect(routes()).toEqual(["stack-compass-compass.yml"]);
    expect(volumeOf("compass-compass")).toBe("compass-compass-den_data");
    expect(volumes.has("compass-compass_data")).toBe(false);
    expect(boxes.has("compass-compass-den-web-1")).toBe(false);
    expect(networks.has("compass-compass-den_default")).toBe(false);
    expect(lines.join("\n")).toContain("stack-compass-compass-den.yml");
    expect(lines.join("\n")).toContain("compass-compass-den_data");
    up(context("compass"));
    expect(volumeOf("compass-compass")).toBe("compass-compass-den_data");
    stackDown(context("compass"), stack("compass"));
    up(context("compass"));
    expect(volumeOf("compass-compass")).toBe("compass-compass-den_data");
    expect(volumes.get("compass-compass-den_data")!.data).toBe("row-1");
  });

  it("takes over on a shared edge, where the file has this Den's header", () => {
    renamed({ managed: false });
    up(context("compass", "compass", { managed: false }));
    expect(routes()).toEqual(["stack-compass-compass.yml"]);
  });

  it("plain takeover when the old project had no volume", () => {
    declared = [];
    projects("old");
    up(context("old"));
    projects("new");
    up(context("new"));
    expect(routes()).toEqual(["stack-compass-new.yml"]);
  });

  it("refuses while both projects exist, before any container or volume is made", () => {
    projects("one", "two");
    up(context("one"));
    const before = snapshot();
    expect(code(() => up(context("two")))).toBe("stack_routes.name_taken");
    expect(snapshot()).toBe(before);
  });

  it("refuses another Den's file, a headerless file on a shared edge, and an unreadable projects file", () => {
    renamed({ managed: false });
    const file = path.join(
      stateDir,
      "dynamic",
      "stack-compass-compass-den.yml",
    );
    const text = fs.readFileSync(file, "utf-8");
    fs.rmSync(path.join(stateDir, "stacks"), { recursive: true });
    const shared = () => up(context("compass", "compass", { managed: false }));

    fs.writeFileSync(file, text.replace(/"id":"[0-9a-f]+"/, '"id":"0000"'));
    let before = snapshot();
    expect(code(shared)).not.toBeNull();
    expect(snapshot()).toBe(before);

    fs.writeFileSync(file, text.slice(text.indexOf("\n") + 1));
    before = snapshot();
    expect(code(shared)).not.toBeNull();
    expect(snapshot()).toBe(before);

    fs.writeFileSync(file, text);
    fs.writeFileSync(
      path.join(tmp, "root", "config", "local", "workspaces.yml"),
      "",
    );
    before = snapshot();
    expect(code(shared)).toBe("stack_takeover.unknown_projects");
    expect(snapshot()).toBe(before);
  });

  it("refuses when both have data, naming both, and switches with the option", () => {
    renamed();
    volumes.set("compass-compass_data", {
      project: "compass-compass",
      key: "data",
      data: "new",
    });
    const before = snapshot();
    let refused: { code?: string; facts?: any } = {};
    try {
      up(context("compass"));
    } catch (e) {
      refused = e as typeof refused;
    }
    expect(refused.code).toBe("stack_takeover.both_volumes");
    expect(refused.facts.volumes[0].old.name).toBe("compass-compass-den_data");
    expect(refused.facts.volumes[0].new.name).toBe("compass-compass_data");
    expect(snapshot()).toBe(before);

    up(context("compass"), "compass", "compass-den");
    expect(volumeOf("compass-compass")).toBe("compass-compass-den_data");
    up(context("compass"));
    expect(volumeOf("compass-compass")).toBe("compass-compass-den_data");
    up(context("compass"), "compass", "compass");
    expect(volumeOf("compass-compass")).toBe("compass-compass_data");
    up(context("compass"));
    expect(volumeOf("compass-compass")).toBe("compass-compass_data");
    expect(volumes.get("compass-compass-den_data")!.data).toBe("row-1");
    expect(code(() => up(context("compass"), "compass", "other"))).toBe(
      "stack_takeover.unknown_choice",
    );
  });

  it("carries on when the new config no longer has an old volume's key, and names it", () => {
    declared = ["data", "cache"];
    renamed();
    declared = ["data"];
    const lines: string[] = [];
    up(context("compass"), "compass", undefined, lines);
    expect(lines.join("\n")).toContain("compass-compass-den_cache");
    expect(volumes.has("compass-compass-den_cache")).toBe(true);
  });

  it("refuses containers this Den did not start", () => {
    renamed();
    boxes.set("stray-1", {
      project: "compass-compass-den",
      owner: "",
      files: "/elsewhere/compose.yml",
      network: "x",
      volume: "",
      running: true,
    });
    const before = snapshot();
    expect(code(() => up(context("compass")))).toBe(
      "stack_takeover.foreign_containers",
    );
    expect(snapshot()).toBe(before);
  });

  it("down with the old name removes what is left, keeps the volume, and does nothing the second time", () => {
    renamed();
    const down = () =>
      downOldProject(
        takeoverTarget(context("compass-den"), stack("compass")),
        "compass-den",
      );
    down();
    expect(routes()).toEqual([]);
    expect(boxes.size).toBe(0);
    expect(networks.size).toBe(0);
    expect(volumes.has("compass-compass-den_data")).toBe(true);
    expect(fs.existsSync(path.join(stateDir, "claims", "compass.json"))).toBe(
      false,
    );
    down();
    networks.set("compass-compass-den_default", "compass-compass-den");
    down();
    expect(networks.size).toBe(0);
    expect(
      code(() =>
        downOldProject(
          takeoverTarget(context("compass"), stack("compass")),
          "compass",
        ),
      ),
    ).toBe("stack_takeover.project_listed");
  });

  it('does not mix up stack "a" in projects "b" and "a-b"', () => {
    projects("b", "a-b");
    up(context("a-b", "a"), "a");
    projects("b");
    const before = routes();
    expect(before).toEqual(["stack-a-a-b.yml"]);
    up(context("b", "a"), "a");
    expect(routes()).toEqual(["stack-a-b.yml"]);
    projects("b", "a-b");
    fs.rmSync(path.join(stateDir, "stacks"), { recursive: true });
    fs.writeFileSync(
      path.join(stateDir, "dynamic", "stack-a-a-b.yml"),
      fs.readFileSync(path.join(stateDir, "dynamic", "stack-a-b.yml"), "utf-8"),
    );
    expect(code(() => up(context("b", "a"), "a"))).toBe(
      "stack_routes.name_taken",
    );
  });
});
