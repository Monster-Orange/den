/* eslint-env node */
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readJson } from "./lib/read-json.mjs";

export const issue = 2451;
export const clauses = [
  "a fresh install fetches the project's repos",
  "Den's CLI, run outside the repos, starts a set, restarts one stack service and stops all",
  "an agent's tools start a set, restart one stack service and stop all",
  "a person's ask from Den's pages reaches the agent",
  "a person's ask from Den's CLI reaches the agent",
  "Den's pages start a set, restart one stack service and stop all",
];
export const timeoutMs = 600000;

const WS = "proj-gate";
const API = "gate2451-api";
const SHOP = "gate2451-shop";
const WORKER = "worker";
const CACHE = "cache";
const IMAGE = "traefik:v3.7.17";
const COMPOSE_PROJECT = `${SHOP}-${WS}`;
const SERVER = { id: "server", workspace: "den-server" };

const CTL = `#!/bin/sh
case "$1" in
  up) nohup sleep 3600 >/dev/null 2>&1 & echo $! >.pid ;;
  down) [ -f .pid ] && kill "$(cat .pid)" 2>/dev/null; rm -f .pid ;;
esac
`;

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

function remote(root, name, files) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, text] of Object.entries(files))
    fs.writeFileSync(path.join(dir, file), text);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "sample");
  return `file://${dir}`;
}

function sample(root, manifest) {
  const api = remote(root, API, {
    "ctl.sh": CTL,
    [manifest]: `version: 1
name: ${API}
services:
  ${API}:
    commands:
      local:
        up: sh ctl.sh up
        down: sh ctl.sh down
        restart: sh ctl.sh down && sh ctl.sh up
`,
  });
  const shop = remote(root, SHOP, {
    "docker-compose.yml": `services:
  ${WORKER}:
    image: ${IMAGE}
  ${CACHE}:
    image: ${IMAGE}
`,
    [manifest]: `version: 1
name: ${SHOP}
compose:
  files: [docker-compose.yml]
services: {}
`,
  });
  return { api, shop };
}

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();

const containers = () =>
  docker(
    "ps",
    "-aq",
    "--filter",
    `label=com.docker.compose.project=${COMPOSE_PROJECT}`,
  )
    .split("\n")
    .filter(Boolean);

function stackState() {
  const ids = containers();
  if (!ids.length) return {};
  const rows = JSON.parse(docker("inspect", ...ids));
  return Object.fromEntries(
    rows.map((c) => [
      c.Config.Labels["com.docker.compose.service"],
      { running: c.State.Running, startedAt: c.State.StartedAt },
    ]),
  );
}

function apiState(dir) {
  try {
    const pid = Number(fs.readFileSync(path.join(dir, ".pid"), "utf8"));
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const state = (apiDir) => {
  const s = stackState();
  return {
    api: apiState(apiDir),
    worker: !!s[WORKER]?.running,
    cache: !!s[CACHE]?.running,
    workerStarted: s[WORKER]?.startedAt ?? null,
    cacheStarted: s[CACHE]?.startedAt ?? null,
  };
};

async function journey(ctx, apiDir, door) {
  const out = { steps: {} };
  const step = async (name, act, done) => {
    const code = await act();
    await ctx.until(() => done(state(apiDir)), 30000, 500);
    out.steps[name] = { code, ...state(apiDir) };
  };
  await step("up", door.up, (s) => s.api && s.worker && s.cache);
  const before = out.steps.up.workerStarted;
  await step(
    "restart",
    door.restart,
    (s) => s.worker && s.workerStarted !== before,
  );
  await step("down", door.down, (s) => !s.api && !s.worker && !s.cache);
  return out;
}

const passed = (j) => {
  const { up, restart, down } = j?.steps ?? {};
  return !!(
    up &&
    restart &&
    down &&
    [up, restart, down].every((s) => s.code === 0) &&
    up.api &&
    up.worker &&
    up.cache &&
    restart.worker &&
    restart.workerStarted !== up.workerStarted &&
    restart.cacheStarted === up.cacheStarted &&
    !down.api &&
    !down.worker &&
    !down.cache
  );
};

function cliDoor(bed, env) {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "gate-2451-outside-"));
  const run =
    (...args) =>
    () =>
      spawnSync(path.join(bed, "bin/den-gate"), args, {
        cwd: outside,
        env,
        encoding: "utf8",
        timeout: 180000,
        input: "",
      }).status;
  const set = [API, `${SHOP}/${WORKER}`, `${SHOP}/${CACHE}`];
  return {
    outside,
    up: run("up", WS, ...set),
    restart: run("restart", WS, `${SHOP}/${WORKER}`),
    down: run("down", WS, ...set),
  };
}

function toolDoor(d, agent) {
  const bin = path.join(d.o.bed, "bin/den-gate");
  const call = async (tool, repo, service) => {
    const args = JSON.stringify({
      repo,
      workspace: WS,
      ...(service ? { service } : {}),
    });
    const r = await agent.sh(`${bin} mcp --call ${tool} '${args}'`, 180000);
    return r.status;
  };
  const each = (tool) => async () => {
    let code = 0;
    for (const [repo, service] of [[API], [SHOP, WORKER], [SHOP, CACHE]])
      code = (await call(tool, repo, service)) || code;
    return code;
  };
  return {
    up: each("service_up"),
    restart: () => call("service_restart", SHOP, WORKER),
    down: each("service_down"),
  };
}

export async function setup(ctx) {
  if (!ctx.den2) return { skip: "needs-den2" };
  const d = await ctx.den2({ product: { testInstall: true } });
  const s = { d };
  const name = d.o.productName;
  fs.appendFileSync(
    path.join(d.o.bed, "config", `${name}.yml`),
    "edge:\n  org: gate2451\n  domain: gate2451.localhost\n  tls: none\n",
  );
  const urls = sample(path.join(d.o.bed, "remotes"), `.${name}.yml`);
  s.added = {};
  for (const [key, url] of Object.entries(urls)) {
    const r = d.cli(["repo", "add", url, "-w", WS, "--json"], {
      timeout: 120000,
    });
    s.added[key] = readJson(r, "repo add");
  }
  return s;
}

export async function run(ctx, s) {
  if (s.skip) return { skip: s.skip };
  const { d } = s;
  const apiDir = s.added.api.path;
  const out = {
    fetched: {
      api: fs.existsSync(path.join(apiDir ?? "", "ctl.sh")),
      shop: fs.existsSync(
        path.join(s.added.shop.path ?? "", "docker-compose.yml"),
      ),
    },
  };
  const cli = cliDoor(d.o.bed, d.o.env);
  s.outside = cli.outside;
  out.cli = await journey(d, apiDir, cli);

  const server = d.agent(SERVER.id, { workspace: SERVER.workspace });
  s.server = server;
  const started = await d.fetch("/api/server-agent/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  out.serverStart = started.status;
  out.serverRunMs = await server.running(30000);
  if (server.state() !== "running") {
    out.serverSaid = JSON.stringify(started.body ?? null).slice(0, 400);
    return out;
  }
  out.tools = await journey(d, apiDir, toolDoor(d, server));

  const since = Date.now();
  const said = await d.fetch(
    `/api/workspaces/${SERVER.workspace}/agents/${SERVER.id}/say`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "gate-2451-ask" }),
    },
  );
  out.sayStatus = said.status;
  out.sayTypedMs = await d.until(
    () => server.typed({ since }).some((k) => k.text.includes("gate-2451-ask")),
    20000,
  );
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
  return [
    row(clauses[0], r.fetched?.api && r.fetched?.shop, r.fetched),
    row(clauses[1], passed(r.cli), r.cli),
    row(clauses[2], passed(r.tools), {
      server: r.serverStart,
      said: r.serverSaid,
      ...r.tools,
    }),
    row(clauses[3], r.sayStatus === 200 && r.sayTypedMs !== null, {
      server: r.serverStart,
      said: r.serverSaid,
      status: r.sayStatus,
      typedMs: r.sayTypedMs,
    }),
    { clause: clauses[4], ok: null, skip: "needs-cli-say" },
    { clause: clauses[5], ok: null, skip: "needs-den2-pages" },
  ];
}

export async function teardown(ctx, s) {
  if (!s?.d) return;
  try {
    const ids = containers();
    if (ids.length) docker("rm", "-f", ...ids);
    const nets = docker(
      "network",
      "ls",
      "-q",
      "--filter",
      `label=com.docker.compose.project=${COMPOSE_PROJECT}`,
    )
      .split("\n")
      .filter(Boolean);
    if (nets.length) docker("network", "rm", ...nets);
    if (s.outside) fs.rmSync(s.outside, { recursive: true, force: true });
    if (s.server?.state()) s.server.stop();
  } finally {
    await s.d.close();
  }
}
