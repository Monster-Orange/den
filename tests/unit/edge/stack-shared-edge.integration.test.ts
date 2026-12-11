import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const mockSpawnSync = jest.fn();
jest.mock("child_process", () => ({
  ...(jest.requireActual("child_process") as object),
  spawnSync: (...a: unknown[]) => mockSpawnSync(...a),
}));

type StackCommand = typeof import("../../../src/projects/stack-command.js");
type Status = typeof import("../../../src/projects/stacks/status.js");
let stack: StackCommand;
let status: Status;

let tmp = "";
let root = "";
let repos = "";
let edgeDir = "";
const saved = { ...process.env };

const up = new Set<string>();
let calls: string[][] = [];
let edgeRunning = true;
const edgeNets = new Map<string, string[]>();

const FOREIGN = "ffffffff";

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

let upKeys: (string | undefined)[] = [];
let psFails = false;

function fakeDocker(_cmd: unknown, a: unknown, o: unknown) {
  const args = a as string[];
  calls.push(args);
  const ok = (stdout = "") => ({ status: 0, stdout, stderr: "" });
  const projectOf = () => {
    const p = args.indexOf("-p");
    return p >= 0 ? args[p + 1] : "";
  };
  if (args[0] === "compose") {
    const project = projectOf();
    if (args.includes("config"))
      return ok(JSON.stringify({ name: project, services: { web: {} } }));
    if (args.includes("up") && project) {
      up.add(project);
      upKeys.push((o as { env?: NodeJS.ProcessEnv })?.env?.SECRET_KEY);
    }
    if (args.includes("down") && project) up.delete(project);
    return ok();
  }
  if (args[0] === "inspect") {
    if (args.includes("{{.State.Running}}"))
      return ok(edgeRunning ? "true\n" : "false\n");
    return ok(
      JSON.stringify(
        Object.fromEntries(
          [...edgeNets].map(([n, Aliases]) => [n, { Aliases }]),
        ),
      ),
    );
  }
  if (args[0] === "network" && args[1] === "connect") {
    const aliases = args.flatMap((x, i) =>
      args[i - 1] === "--alias" ? [x] : [],
    );
    edgeNets.set(args[args.length - 2], aliases);
    return ok();
  }
  if (args[0] === "network" && args[1] === "disconnect") {
    edgeNets.delete(args[2]);
    return ok();
  }
  if (args[0] === "ps") {
    const f = args.find((x) =>
      x.startsWith("label=com.docker.compose.project="),
    );
    const project = f?.split("=")[2] ?? "";
    if (psFails && args.includes("-a"))
      return { status: 1, stdout: "", stderr: "" };
    if (args.includes("-q")) return ok(up.has(project) ? "c0ffee\n" : "");
    if (args.some((x) => x.includes("{{.Networks}}")))
      return ok(up.has(project) ? `${project}_default\n` : "");
    return ok("");
  }
  return ok();
}

async function stackCmd(argv: string[]): Promise<string> {
  const out: string[] = [];
  const log = jest.spyOn(console, "log").mockImplementation((...m) => {
    out.push(m.join(" "));
  });
  const err = jest.spyOn(console, "error").mockImplementation((...m) => {
    out.push(m.join(" "));
  });
  try {
    await stack.cmdStack(argv);
  } finally {
    log.mockRestore();
    err.mockRestore();
  }
  return out.join("\n");
}

const denId = (home: string): string =>
  createHash("sha256").update(path.resolve(home)).digest("hex").slice(0, 8);

const dyn = (f = ""): string => path.join(edgeDir, "dynamic", f);
const routes = (): string[] =>
  fs.readdirSync(dyn()).filter((f) => f.startsWith("stack-"));

const edgeCalls = (): string[][] =>
  calls.filter((a) => a.some((x) => x === "acme-edge"));

const edgeLifecycle = (): string[][] =>
  calls.filter(
    (a) =>
      a.includes(path.join(edgeDir, "compose.yml")) ||
      (a[0] === "compose" && a.includes("acme-edge")) ||
      (["run", "rm", "stop", "start", "restart", "kill", "create"].includes(
        a[0],
      ) &&
        a.includes("acme-edge")),
  );

const edgeUntouched = (): void => {
  expect(edgeLifecycle()).toEqual([]);
  expect(fs.existsSync(path.join(edgeDir, "compose.yml"))).toBe(false);
  expect(fs.readFileSync(dyn("000-den.yml"), "utf-8")).toBe(
    "# the edge's own routes\nhttp: {}\n",
  );
};

beforeAll(async () => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-stack-shared-edge-")),
  );
  root = path.join(tmp, "den");
  repos = path.join(tmp, "repos");
  edgeDir = path.join(tmp, "edge");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "github_org: acme",
      "brand:",
      "  name: Second Den",
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      `  state_dir: ${edgeDir}`,
      "  managed: false",
      "  tls: none",
      "defaults:",
      "  workspaces:",
      "    ws-a:",
      "      repos: [shop]",
      "",
    ].join("\n"),
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    "shop:\n  gh: acme/shop\nblog:\n  gh: acme/blog\n",
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [ws-a]",
      "focus: ws-a",
      "workspaces:",
      "  ws-a:",
      "    services:",
      "      shop:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "shop")}`,
      "      blog:",
      "        mode: dev-managed",
      `        path: ${path.join(repos, "blog")}`,
      "",
    ].join("\n"),
  );
  write(
    path.join(repos, "blog", ".den.yml"),
    [
      "name: blog",
      "compose:",
      "  routes: { web: web:80 }",
      "services:",
      "  blog:",
      "    health:",
      "      local: { type: http, url: 'http://127.0.0.1:9/health' }",
      "",
    ].join("\n"),
  );
  write(path.join(repos, "blog", "docker-compose.yml"), "services: {}\n");
  write(
    path.join(repos, "shop", ".den.yml"),
    [
      "name: shop",
      "compose:",
      "  routes: { app: web:80 }",
      "  generate: [SECRET_KEY]",
      "services:",
      "  shop:",
      "    health:",
      "      local: { type: http, url: 'http://127.0.0.1:9/health' }",
      "",
    ].join("\n"),
  );
  write(path.join(repos, "shop", "docker-compose.yml"), "services: {}\n");
  process.env.DEN_ROOT = root;
  process.env.DEN_HOME = path.join(tmp, "home-one");
  process.env.DEN_DAEMONS_FILE = path.join(tmp, "daemons.json");
  process.env.DEN_WORKSPACE_OVERRIDE = "ws-a";
  delete process.env.DEN_EDGE_DIR;
  delete process.env.DEN_STACK_WORKSPACE;
  stack = await import("../../../src/projects/stack-command.js");
  status = await import("../../../src/projects/stacks/status.js");
});

afterAll(() => {
  process.env = saved;
  fs.rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  up.clear();
  edgeNets.clear();
  calls = [];
  upKeys = [];
  psFails = false;
  edgeRunning = true;
  process.env.DEN_HOME = path.join(tmp, "home-one");
  mockSpawnSync.mockReset();
  mockSpawnSync.mockImplementation(fakeDocker);
  fs.rmSync(edgeDir, { recursive: true, force: true });
  write(dyn("000-den.yml"), "# the edge's own routes\nhttp: {}\n");
});

describe("a Den with edge.managed: false runs stacks on the shared edge", () => {
  it("stack up, restart and down start, stop and recreate no edge", async () => {
    await stackCmd(["up", "shop"]);
    expect(up.has("shop-ws-a")).toBe(true);
    await stackCmd(["restart", "shop"]);
    expect(up.has("shop-ws-a")).toBe(true);
    await stackCmd(["down", "shop"]);
    expect(up.has("shop-ws-a")).toBe(false);
    edgeUntouched();
    const composeUps = calls.filter(
      (a) => a[0] === "compose" && a.includes("up"),
    );
    expect(composeUps.length).toBe(2);
  });

  it("stack up service and its listing work too", async () => {
    await stackCmd(["up", "shop", "--service", "web"]);
    expect(up.has("shop-ws-a")).toBe(true);
    expect(
      status
        .stackStatuses(status.loadStackContext("ws-a"))
        .map((s) => s.name)
        .sort(),
    ).toEqual(["blog", "shop"]);
    edgeUntouched();
  });

  it("refuses to start when the shared edge is not running, and says whose it is", async () => {
    edgeRunning = false;
    await expect(stackCmd(["up", "shop"])).rejects.toThrow(
      /edge acme-edge is not running\. Another Den runs it/,
    );
    expect(up.size).toBe(0);
    expect(routes()).toEqual([]);
  });
});

describe("its routes in the shared edge", () => {
  const own = (): string =>
    `stack-${denId(path.join(tmp, "home-one"))}.shop-ws-a.yml`;

  it("are added on up in a file of its own, and removed on down", async () => {
    const theirs = dyn("stack-other-ws.yml");
    write(
      theirs,
      "http:\n  routers:\n    r:\n      rule: Host(`x.blog.acme.localhost`)\n      service: r\n  services:\n    r: {}\n",
    );
    await stackCmd(["up", "shop"]);
    expect(routes().sort()).toEqual([own(), "stack-other-ws.yml"].sort());
    const text = fs.readFileSync(dyn(own()), "utf-8");
    expect(text).toContain(
      `# Owner: second-den (${denId(path.join(tmp, "home-one"))})`,
    );
    expect(text).toContain("Host(`app.shop.acme.localhost`)");
    expect(text).toContain("- web");
    expect(text).toContain("http://shop-ws-a-web-1:80");
    await stackCmd(["down", "shop"]);
    expect(routes()).toEqual(["stack-other-ws.yml"]);
    expect(fs.readFileSync(dyn("000-den.yml"), "utf-8")).toBe(
      "# the edge's own routes\nhttp: {}\n",
    );
    expect(fs.existsSync(theirs)).toBe(true);
  });
});

describe("two Dens on one stack name or host", () => {
  it("the second is refused, naming the first, before anything starts", async () => {
    await stackCmd(["up", "shop"]);
    const first = denId(path.join(tmp, "home-one"));
    calls = [];
    process.env.DEN_HOME = path.join(tmp, "home-two");
    up.clear();
    await expect(stackCmd(["up", "shop"])).rejects.toThrow(
      new RegExp(
        `app\\.shop\\.acme\\.localhost is already routed by the Den "second-den" \\(id ${first}, stack-${first}\\.shop-ws-a\\.yml\\)`,
      ),
    );
    expect(calls.filter((a) => a[0] === "compose")).toEqual([]);
    expect(routes()).toEqual([`stack-${first}.shop-ws-a.yml`]);
  });

  it("a Den that wrote no header is named by its file, and the whole stack name is taken", async () => {
    write(
      dyn("stack-shop-main.yml"),
      "http:\n  routers:\n    r:\n      rule: Host(`admin.shop.acme.localhost`)\n      service: r\n  services:\n    r: {}\n",
    );
    await expect(stackCmd(["up", "shop"])).rejects.toThrow(
      /admin\.shop\.acme\.localhost is already routed by the Den that runs this edge \(stack-shop-main\.yml\)/,
    );
    expect(up.size).toBe(0);
  });

  it("a Den's own earlier file is not a clash: up twice is fine", async () => {
    await stackCmd(["up", "shop"]);
    await stackCmd(["up", "shop"]);
    expect(routes().length).toBe(1);
  });
});

describe("containers reach the hosts by name", () => {
  it("joins the shared edge to the stack's network with an alias for every routed host", async () => {
    write(
      dyn(`stack-${FOREIGN}.blog-main.yml`),
      `# Owner: first-den (${FOREIGN})\nhttp:\n  routers:\n    r:\n      rule: Host(\`web.blog.acme.localhost\`)\n      service: r\n  services:\n    r: {}\n`,
    );
    await stackCmd(["up", "shop"]);
    const joins = calls.filter(
      (a) =>
        a[0] === "network" && a[1] === "connect" && a.includes("acme-edge"),
    );
    expect(joins).toEqual([
      [
        "network",
        "connect",
        "--alias",
        "app.shop.acme.localhost",
        "--alias",
        "web.blog.acme.localhost",
        "shop-ws-a_default",
        "acme-edge",
      ],
    ]);
    edgeUntouched();
    expect(edgeCalls().length).toBeGreaterThan(0);
  });

  it("stack down leaves the network to the edge's other users and stops nothing", async () => {
    await stackCmd(["up", "shop"]);
    await stackCmd(["down", "shop"]);
    edgeUntouched();
  });
});

describe("restart checks before it takes anything down", () => {
  it("with the shared edge stopped, it is refused and the stack stays up with its route", async () => {
    await stackCmd(["up", "shop"]);
    const file = routes()[0];
    edgeRunning = false;
    calls = [];
    await expect(stackCmd(["restart", "shop"])).rejects.toThrow(
      /edge acme-edge is not running/,
    );
    expect(calls.filter((a) => a[0] === "compose")).toEqual([]);
    expect(up.has("shop-ws-a")).toBe(true);
    expect(routes()).toEqual([file]);
  });

  it("when another Den has taken the name meanwhile, it is refused and nothing goes down", async () => {
    await stackCmd(["up", "shop"]);
    const file = routes()[0];
    write(
      dyn("stack-shop-main.yml"),
      "http:\n  routers:\n    r:\n      rule: Host(`api.shop.acme.localhost`)\n      service: r\n  services:\n    r: {}\n",
    );
    calls = [];
    await expect(stackCmd(["restart", "shop"])).rejects.toThrow(
      /already routed by the Den that runs this edge/,
    );
    expect(calls.filter((a) => a[0] === "compose")).toEqual([]);
    expect(up.has("shop-ws-a")).toBe(true);
    expect(fs.existsSync(dyn(file))).toBe(true);
  });
});

describe("the rejoin covers every Den's running stacks in the edge's route files", () => {
  it("the second Den's up joins the edge Den's running stack network, with the new host", async () => {
    write(
      dyn("stack-blog-main.yml"),
      "http:\n  routers:\n    r:\n      rule: Host(`web.blog.acme.localhost`)\n      service: r\n  services:\n    r: {}\n",
    );
    up.add("blog-main");
    await stackCmd(["up", "shop"]);
    const joined = new Map(
      calls
        .filter((a) => a[0] === "network" && a[1] === "connect")
        .map((a) => [
          a[a.length - 2],
          a.filter((_, i) => a[i - 1] === "--alias"),
        ]),
    );
    expect(joined.get("blog-main_default")).toEqual([
      "app.shop.acme.localhost",
      "web.blog.acme.localhost",
    ]);
    expect(joined.get("shop-ws-a_default")).toEqual([
      "app.shop.acme.localhost",
      "web.blog.acme.localhost",
    ]);
  });
});

describe("taking over the edge Den's generated secrets", () => {
  const oldFile = (): string =>
    path.join(edgeDir, "stacks", "shop-ws-a", "generated.env");
  const stacksDir = (): string => path.join(edgeDir, "stacks");
  const mineDir = (): string =>
    path.join(stacksDir(), `${denId(path.join(tmp, "home-one"))}.shop-ws-a`);
  const mineFile = (): string => path.join(mineDir(), "generated.env");
  const plant = (text = "SECRET_KEY=old-secret\n"): void =>
    write(oldFile(), text);
  const mode = (f: string): number => fs.statSync(f).mode & 0o777;
  const composeUps = (): string[][] =>
    calls.filter((a) => a[0] === "compose" && a.includes("up"));

  it("copies the file, says where from, leaves the old one, and up uses the same values", async () => {
    plant();
    const out = await stackCmd(["up", "shop", "--take-over-secrets"]);
    expect(out).toContain(
      `took over generated secrets for shop-ws-a from ${oldFile()}`,
    );
    expect(fs.readFileSync(mineFile(), "utf-8")).toBe(
      "SECRET_KEY=old-secret\n",
    );
    expect(fs.readFileSync(oldFile(), "utf-8")).toBe("SECRET_KEY=old-secret\n");
    expect(mode(mineDir())).toBe(0o700);
    expect(mode(mineFile())).toBe(0o600);
    expect(upKeys).toEqual(["old-secret"]);
    await stackCmd(["up", "shop"]);
    expect(upKeys).toEqual(["old-secret", "old-secret"]);
  });

  it("the agent tools' route: the environment variable the server sets does the same, and an empty one does not", async () => {
    plant();
    process.env.DEN_TAKE_OVER_SECRETS = "";
    await expect(stackCmd(["up", "shop"])).rejects.toThrow(
      /--take-over-secrets/,
    );
    process.env.DEN_TAKE_OVER_SECRETS = "1";
    try {
      await stackCmd(["up", "shop"]);
    } finally {
      delete process.env.DEN_TAKE_OVER_SECRETS;
    }
    expect(upKeys).toEqual(["old-secret"]);
  });

  it("is refused while the old stack has containers, and copies nothing", async () => {
    plant();
    up.add("shop-ws-a");
    await expect(
      stackCmd(["up", "shop", "--take-over-secrets"]),
    ).rejects.toThrow(
      /shop-ws-a is still running or routed in the Den that owns it\. Run `stack down` there first/,
    );
    expect(fs.existsSync(mineDir())).toBe(false);
    expect(composeUps()).toEqual([]);
  });

  it("is refused while the old stack's route file is there, and copies nothing", async () => {
    plant();
    write(
      dyn("stack-shop-ws-a.yml"),
      "http:\n  routers:\n    r:\n      rule: Host(`x.other.acme.localhost`)\n      service: r\n  services:\n    r: {}\n",
    );
    await expect(
      stackCmd(["up", "shop", "--take-over-secrets"]),
    ).rejects.toThrow(/still running or routed in the Den that owns it/);
    expect(fs.existsSync(mineDir())).toBe(false);
    expect(composeUps()).toEqual([]);
  });

  it("when this Den already has a generated.env, a repeated request is a quiet no-op that keeps it", async () => {
    plant();
    write(mineFile(), "SECRET_KEY=mine\n");
    await stackCmd(["up", "shop", "--take-over-secrets"]);
    expect(fs.readFileSync(mineFile(), "utf-8")).toBe("SECRET_KEY=mine\n");
    expect(upKeys).toEqual(["mine"]);
  });

  it("is refused, closed, when the old stack's containers cannot be listed", async () => {
    plant();
    psFails = true;
    await expect(
      stackCmd(["up", "shop", "--take-over-secrets"]),
    ).rejects.toThrow(/could not be checked for running containers/);
    expect(fs.existsSync(mineDir())).toBe(false);
    expect(composeUps()).toEqual([]);
  });

  it("sets the stack folder to 0700 even when it was there already", async () => {
    plant();
    fs.mkdirSync(mineDir(), { recursive: true, mode: 0o755 });
    fs.chmodSync(mineDir(), 0o755);
    await stackCmd(["up", "shop", "--take-over-secrets"]);
    expect(mode(mineDir())).toBe(0o700);
    expect(mode(mineFile())).toBe(0o600);
  });

  it("applies only to the stacks named that have generate keys: a named stack without them just starts", async () => {
    plant();
    await stackCmd(["up", "shop", "blog", "--take-over-secrets"]);
    expect(fs.readFileSync(mineFile(), "utf-8")).toBe(
      "SECRET_KEY=old-secret\n",
    );
    expect(up.has("blog-ws-a") && up.has("shop-ws-a")).toBe(true);
    expect(upKeys).toEqual(["old-secret", undefined].sort());
  });

  it("plain stack up of several stacks checks every one before starting any", async () => {
    write(
      dyn("stack-blog-main.yml"),
      "http:\n  routers:\n    r:\n      rule: Host(`x.blog.acme.localhost`)\n      service: r\n  services:\n    r: {}\n",
    );
    await expect(stackCmd(["up", "shop", "blog"])).rejects.toThrow(
      /already routed by the Den that runs this edge/,
    );
    expect(composeUps()).toEqual([]);
    expect(up.size).toBe(0);
  });

  it("is refused when the edge Den has nothing to take over", async () => {
    await expect(
      stackCmd(["up", "shop", "--take-over-secrets"]),
    ).rejects.toThrow(/nothing to take over/);
    expect(composeUps()).toEqual([]);
  });

  it("without the flag, a stack with generated keys the edge Den already holds is refused, and nothing is copied or generated", async () => {
    plant();
    await expect(stackCmd(["up", "shop"])).rejects.toThrow(
      /generated secrets at .*generated\.env, and this Den has none.*stack down.*--take-over-secrets.*take_over: true/s,
    );
    expect(fs.existsSync(mineDir())).toBe(false);
    expect(composeUps()).toEqual([]);
  });

  it("stack down makes no new keys in a Den that has none yet", async () => {
    plant();
    await stackCmd(["down", "shop"]);
    expect(fs.existsSync(mineFile())).toBe(false);
  });

  it("restart is refused before it takes anything down, and the stack stays up", async () => {
    plant();
    up.add("shop-ws-a");
    await expect(stackCmd(["restart", "shop"])).rejects.toThrow(
      /--take-over-secrets/,
    );
    expect(calls.filter((a) => a[0] === "compose")).toEqual([]);
    expect(up.has("shop-ws-a")).toBe(true);
    expect(fs.existsSync(mineFile())).toBe(false);
  });

  it("with no file at the edge Den, a plain up makes its own keys and copies nothing", async () => {
    await stackCmd(["up", "shop"]);
    expect(upKeys.length).toBe(1);
    expect(upKeys[0]).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(fs.existsSync(oldFile())).toBe(false);
  });
});
