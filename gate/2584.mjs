/* eslint-env node */
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readJson } from "./lib/read-json.mjs";

export const issue = 2584;
export const items = [2584];
export const clauses = [
  "a second Den with edge.managed: false, at den.<customer>.<domain>, runs stack up and serves <app>.<customer>.<domain> through the shared edge",
  "a stack started before claims keeps its name: the other Den is refused, and the first Den can still stop it",
];
export const timeoutMs = 600000;

const WS = "proj-gate";
const SHOP = "gate2584-shop";
const ORG = "gate2584";
const DOMAIN = "gate2584.localhost";
const EDGE = `${ORG}-edge`;
const IMAGE = "traefik:v3.7.17";
const PROJECT = `${SHOP}-${WS}`;
const SITE = `app.${SHOP}.${DOMAIN}`;
const OWN_ADDRESS = `den.${SHOP}.${DOMAIN}`;

const git = (cwd, ...args) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=gate",
      "-c",
      "user.email=gate@example.invalid",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, stdio: "pipe" },
  );

function remote(root, manifest, route) {
  const dir = path.join(root, SHOP);
  fs.mkdirSync(dir, { recursive: true });
  const files = {
    "docker-compose.yml": `services:
  web:
    image: ${IMAGE}
    command:
      - --entrypoints.web.address=:80
      - --ping=true
      - --ping.entryPoint=web
`,
    [manifest]: `version: 1
name: ${SHOP}
compose:
  files: [docker-compose.yml]
  routes:
    ${route}: web:80
entrypoint: web
services:
  web: {}
`,
  };
  for (const [file, text] of Object.entries(files))
    fs.writeFileSync(path.join(dir, file), text);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "sample");
  return `file://${dir}`;
}

function distribution(d, edgeDir, managed) {
  const root = d.o.bed;
  const bin = path.join(root, "bin", d.o.productName);
  if (!fs.existsSync(bin)) fs.symlinkSync("den-gate", bin);
  fs.appendFileSync(
    path.join(root, "config", `${d.o.productName}.yml`),
    [
      "edge:",
      `  org: ${ORG}`,
      `  domain: ${DOMAIN}`,
      "  tls: none",
      `  state_dir: ${edgeDir}`,
      ...(managed
        ? [`  routes: { den.${SHOP}: "http://host.docker.internal:9" }`]
        : ["  managed: false"]),
      "",
    ].join("\n"),
  );
}

const cli = (d, cwd, ...args) => {
  const r = spawnSync(path.join(d.o.bed, "bin/den-gate"), args, {
    cwd,
    env: d.o.env,
    encoding: "utf8",
    timeout: 300000,
    input: "",
  });
  return r.status === 0
    ? { code: 0 }
    : { code: r.status, said: String(r.stderr || r.stdout).slice(-800) };
};

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();

const quiet = (...args) =>
  spawnSync("docker", args, { encoding: "utf8", timeout: 20000 }).status === 0;

const ids = (...filter) =>
  docker("ps", "-aq", ...filter)
    .split("\n")
    .filter(Boolean);

const running = () =>
  ids(
    "--filter",
    `label=com.docker.compose.project=${PROJECT}`,
    "--filter",
    "status=running",
  ).length > 0;

function hosts(edgeDir) {
  const dir = path.join(edgeDir, "dynamic");
  const found = new Set();
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    for (const [, host] of text.matchAll(/Host\(`([^`]+)`\)/g))
      if (host.includes(SHOP)) found.add(host);
  }
  return [...found].sort();
}

const throughEdge = (host) =>
  quiet(
    "exec",
    EDGE,
    "wget",
    "-q",
    "-O-",
    "--header",
    `Host: ${host}`,
    "http://127.0.0.1/ping",
  );

const settled = async (ctx, ok) =>
  (await ctx.until(ok, 60000, 1000).then(
    () => ok(),
    () => false,
  )) === true;

function beforeClaims(edgeDir) {
  fs.rmSync(path.join(edgeDir, "claims"), { recursive: true, force: true });
  const file = path.join(edgeDir, "dynamic", `stack-${PROJECT}.yml`);
  const text = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, text.replace(/^# den-claim: .*\n/, ""));
}

export async function setup(ctx) {
  if (!ctx.den2) return { skip: "needs-den2" };
  const owner = await ctx.den2({ product: { testInstall: true } });
  const peer = await ctx.den2({
    product: {
      name: "den-peer",
      prefix: "DEN_PEER",
      brand: "Den Peer",
      testInstall: true,
    },
  });
  const edgeDir = path.join(owner.o.bed, "shared-edge");
  distribution(owner, edgeDir, true);
  distribution(peer, edgeDir, false);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "gate-2584-outside-"));
  const forPeer = remote(
    path.join(owner.o.bed, "remotes"),
    `.${peer.o.productName}.yml`,
    "app",
  );
  const forOwner = remote(
    path.join(peer.o.bed, "remotes"),
    `.${owner.o.productName}.yml`,
    "api",
  );
  const add = (d, repo) =>
    readJson(
      d.cli(["repo", "add", repo, "-w", WS, "--json"], { timeout: 120000 }),
      "repo add",
    );
  const s = { owner, peer, edgeDir, outside };
  s.added = { peer: add(peer, forPeer), owner: add(owner, forOwner) };
  s.edgeUp = cli(owner, outside, "edge", "up");
  return s;
}

export async function run(ctx, s) {
  if (s.skip) return { skip: s.skip };
  const { owner, peer, edgeDir, outside } = s;
  const out = { edgeUp: s.edgeUp, before: hosts(edgeDir) };

  const up = cli(peer, outside, "stack", "up", SHOP);
  out.up = { ...up, hosts: hosts(edgeDir) };
  out.served = await settled(peer, () => throughEdge(SITE));
  out.down = { ...cli(peer, outside, "stack", "down", SHOP) };

  const first = cli(owner, outside, "stack", "up", SHOP);
  if (first.code === 0) beforeClaims(edgeDir);
  const other = cli(peer, outside, "stack", "up", SHOP);
  const stop = cli(owner, outside, "stack", "down", SHOP);
  await settled(owner, () => !running());
  out.older = {
    first,
    refused: other.code !== 0,
    refusedAs: String(other.said ?? "").includes("stack_claim.host_taken"),
    stop,
    stopped: !running(),
  };
  return out;
}

export function expect(result) {
  const r = result ?? {};
  if (r.skip)
    return clauses.map((clause) => ({ clause, ok: null, skip: r.skip }));
  const row = (clause, ok, seen) => ({
    clause,
    ok: !!ok,
    detail: JSON.stringify(seen ?? null),
  });
  const o = r.older;
  return [
    row(
      clauses[0],
      r.edgeUp?.code === 0 &&
        r.before?.includes(OWN_ADDRESS) &&
        r.up?.code === 0 &&
        r.up.hosts.includes(SITE) &&
        r.up.hosts.includes(OWN_ADDRESS) &&
        r.served &&
        r.down?.code === 0,
      { edgeUp: r.edgeUp, before: r.before, up: r.up, served: r.served },
    ),
    row(
      clauses[1],
      o &&
        o.first.code === 0 &&
        o.refused &&
        o.refusedAs &&
        o.stop.code === 0 &&
        o.stopped,
      o,
    ),
  ];
}

export async function teardown(ctx, s) {
  if (!s?.owner) return;
  try {
    const left = [
      ...ids("--filter", `label=com.docker.compose.project=${PROJECT}`),
      ...ids("--filter", `name=^${EDGE}$`),
    ];
    if (left.length) docker("rm", "-f", ...left);
    for (const net of [`${PROJECT}_default`, EDGE]) quiet("network", "rm", net);
    fs.rmSync(s.outside, { recursive: true, force: true });
  } finally {
    await s.peer.close();
    await s.owner.close();
  }
}
