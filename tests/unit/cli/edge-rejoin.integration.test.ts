import {
  beforeAll,
  beforeEach,
  afterAll,
  describe,
  expect,
  it,
} from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp = "";
let root = "";
let shim = "";
let log = "";
let runningFile = "";
let netsFile = "";
let edgeDir = "";
const STACKS = ["shop", "blog", "docs"];

function write(file: string, content: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

function den(args: string[]): { code: number; out: string } {
  const r = spawnSync(path.join(ENGINE, "bin", "den"), args, {
    cwd: root,
    encoding: "utf-8",
    input: "",
    env: {
      HOME: path.join(tmp, "home"),
      PATH: `${shim}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      DEN_ROOT: root,
      DEN_HOME: path.join(tmp, "home", ".den"),
      DEN_DAEMONS_FILE: path.join(tmp, "daemons.json"),
      FORCE_COLOR: "0",
      NO_COLOR: "1",
    },
    timeout: 60_000,
  });
  return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
}

const connects = () =>
  fs
    .readFileSync(log, "utf-8")
    .split("\n")
    .map((l) => l.replace(/ --alias \S+/g, ""))
    .filter((l) => {
      const [object, verb] = l.split(" ");
      return object === "network" && verb === "connect";
    });
const routesFile = (project: string, dir = edgeDir) =>
  write(
    path.join(dir, "dynamic", `stack-${project}.yml`),
    `http:\n  routers:\n    ${project}:\n      rule: Host(\`app.${project}.fixture.localhost\`)\n      service: ${project}\n  services:\n    ${project}:\n      loadBalancer:\n        servers:\n          - url: http://h:1\n`,
  );

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-rejoin-")));
  root = path.join(tmp, "den");
  const repos = path.join(tmp, "repos");
  edgeDir = path.join(tmp, "edge");
  shim = path.join(tmp, "shim");
  log = path.join(tmp, "docker.log");
  runningFile = path.join(tmp, "running");
  netsFile = path.join(tmp, "edge-nets");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      "  publish: false",
      "  tls: none",
      `  state_dir: ${edgeDir}`,
      "",
    ].join("\n"),
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    STACKS.map((s) => `${s}:\n  gh: acme/${s}\n`).join(""),
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [default]",
      "focus: default",
      "workspaces:",
      "  default:",
      "    services:",
      ...STACKS.flatMap((s) => [
        `      ${s}:`,
        "        mode: dev-managed",
        `        path: ${path.join(repos, s)}`,
      ]),
      "",
    ].join("\n"),
  );
  for (const s of STACKS) {
    write(
      path.join(repos, s, ".den.yml"),
      `name: ${s}\ncompose:\n  routes: { app: web:80 }\nservices:\n  ${s}: {}\n`,
    );
    write(path.join(repos, s, "docker-compose.yml"), "services: {}\n");
  }
  write(
    path.join(shim, "docker"),
    [
      "#!/bin/sh",
      `printf '%s\\n' "$*" >> '${log}'`,
      'p=""; prev=""',
      'for a in "$@"; do [ "$prev" = "-p" ] && p="$a"; prev="$a"; done',
      'case " $* " in',
      "  *' inspect --type container '*) exit 1 ;;",
      `  *' inspect -f '*NetworkSettings*) awk 'BEGIN{printf "{"} {printf "%s\\"%s\\":{\\"Aliases\\":[", s, $1; for(i=2;i<=NF;i++) printf "%s\\"%s\\"", (i>2?",":""), $i; printf "]}"; s=","} END{print "}"}' '${netsFile}' ;;`,
      `  *' ps --filter label=com.docker.compose.project='*)`,
      '    for a in "$@"; do case "$a" in label=*) want="${a#label=com.docker.compose.project=}" ;; esac; done',
      `    grep -qx "$want" '${runningFile}' && echo "\${want}_default" ;;`,
      `  *' ps -q --filter label=com.docker.compose.project='*)`,
      '    for a in "$@"; do want="${a#label=com.docker.compose.project=}"; done',
      `    grep -qx "$want" '${runningFile}' && echo "id-$want" ;;`,
      `  *' config --format json '*) echo "{\\"name\\":\\"$p\\",\\"services\\":{\\"web\\":{\\"ports\\":[{\\"target\\":80}]}}}" ;;`,
      `  ' network connect '*) shift 2; al=""; while [ "$1" = --alias ]; do al="$al $2"; shift 2; done; echo "$1$al" >> '${netsFile}' ;;`,
      `  ' network disconnect '*) grep -v "^$3\\( \\|$\\)" '${netsFile}' > '${netsFile}.n'; mv '${netsFile}.n' '${netsFile}' ;;`,
      "esac",
      "exit 0",
      "",
    ].join("\n"),
    0o755,
  );
});

beforeEach(() => {
  write(log, "");
  write(runningFile, "");
  write(netsFile, "acme-edge\n");
  fs.rmSync(path.join(edgeDir, "dynamic"), { recursive: true, force: true });
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("edge up rejoins running stacks' networks", () => {
  it("two running stacks and one stopped, each with a routes file: connects for the two running only", () => {
    for (const p of ["shop-main", "blog-main", "docs-main"]) routesFile(p);
    write(runningFile, "shop-main\nblog-main\n");
    const r = den(["edge", "up"]);
    expect(r.code).toBe(0);
    expect(connects().sort()).toEqual([
      "network connect blog-main_default acme-edge",
      "network connect shop-main_default acme-edge",
    ]);
    expect(r.out).toContain("rejoined shop-main_default (shop-main)");
    expect(r.out).toContain("rejoined blog-main_default (blog-main)");
    expect(r.out).not.toContain("docs-main");
  });

  it("a network the edge is on already is a no-op", () => {
    routesFile("shop-main");
    routesFile("blog-main");
    write(runningFile, "shop-main\nblog-main\n");
    write(
      netsFile,
      "acme-edge\nshop-main_default app.blog.acme.localhost app.docs.acme.localhost app.shop.acme.localhost den.acme.localhost\n",
    );
    const r = den(["edge", "up"]);
    expect(r.code).toBe(0);
    expect(connects()).toEqual(["network connect blog-main_default acme-edge"]);
    expect(r.out).not.toContain("rejoined shop-main_default");
    write(log, "");
    expect(den(["edge", "up"]).code).toBe(0);
    expect(connects()).toEqual([]);
  });

  it("a routes file for a project outside this config is ignored; a running stack with no routes file here is joined", () => {
    routesFile("shop-main");
    routesFile("intruder-main");
    routesFile("docs-main", path.join(tmp, "other-edge"));
    write(runningFile, "shop-main\nintruder-main\ndocs-main\n");
    const r = den(["edge", "up"]);
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(edgeDir, "rejected"))).toBe(false);
    expect(connects().sort()).toEqual([
      "network connect docs-main_default acme-edge",
      "network connect shop-main_default acme-edge",
    ]);
    const calls = fs.readFileSync(log, "utf-8");
    expect(connects().some((c) => c.includes("intruder-main_default"))).toBe(false);
    expect(calls).not.toContain("-p intruder-main");
    expect(calls).toContain("--alias app.intruder-main.fixture.localhost");
    expect(calls).not.toContain("-p docs-main");
  });

  it("stack up's implicit edge up rejoins the other running stacks too", () => {
    routesFile("blog-main");
    write(runningFile, "blog-main\n");
    const r = den(["stack", "up", "shop"]);
    expect(r.code).toBe(0);
    expect(connects()).toContain("network connect blog-main_default acme-edge");
    expect(r.out).toContain("rejoined blog-main_default (blog-main)");
  });
});
