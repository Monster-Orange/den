/* eslint-env node */
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readJson } from "./lib/read-json.mjs";

export const issue = 2465;
export const items = [2465, 2536, 2543];
export const clauses = [
  "a Den with edge.managed: false runs stack up, down and restart without starting, stopping or recreating the edge",
  "its stack routes are added to the shared edge, and removed on stack down, without a restart of the edge",
  "two Dens cannot silently take the same stack name or host: the second is refused, naming the owner",
  "containers reach those hosts by name",
  "the CLI, an agent's tools and Den's pages start, restart and stop its stack services",
  "a stack up refused because the Compose project holds containers the Den did not start leaves no claim, so the other Den's up is not refused as taken",
];
export const timeoutMs = 900000;

const WS = "proj-gate";
const SHOP = "gate2465-shop";
const WORKER = "worker";
const CACHE = "cache";
const ORG = "gate2465";
const DOMAIN = "gate2465.localhost";
const EDGE = `${ORG}-edge`;
const IMAGE = "traefik:v3.7.17";
const COMPOSE_PROJECT = `${SHOP}-${WS}`;
const ASKER = { id: "gate2465-asker", workspace: WS };
const BROWSERS = ["chromium", "webkit"];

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

const PERSONA = `---
name: tester
description: runs the shared-edge stack check
---
Wait for what you are asked to do.
`;

function remote(root, manifest) {
  const dir = path.join(root, SHOP);
  fs.mkdirSync(dir, { recursive: true });
  const files = {
    "docker-compose.yml": `services:
  ${WORKER}:
    image: ${IMAGE}
  ${CACHE}:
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
    www: ${CACHE}:80
entrypoint: ${CACHE}
services:
  ${WORKER}: {}
  ${CACHE}: {}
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
  const name = d.o.productName;
  const bin = path.join(root, "bin", name);
  if (!fs.existsSync(bin)) fs.symlinkSync("den-gate", bin);
  fs.mkdirSync(path.join(root, "personas"), { recursive: true });
  fs.writeFileSync(path.join(root, "personas", "tester.md"), PERSONA);
  fs.appendFileSync(
    path.join(root, "config", `${name}.yml`),
    [
      "edge:",
      `  org: ${ORG}`,
      `  domain: ${DOMAIN}`,
      "  tls: none",
      `  state_dir: ${edgeDir}`,
      ...(managed ? [] : ["  managed: false"]),
      "agents:",
      "  persona_packs: [personas]",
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
  return answer(r.status, r.stderr || r.stdout);
};

const answer = (code, text) =>
  code === 0 ? { code } : { code, said: String(text ?? "").slice(-800) };

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();

const ids = (...filter) =>
  docker("ps", "-aq", ...filter)
    .split("\n")
    .filter(Boolean);

const shopContainers = () =>
  ids("--filter", `label=com.docker.compose.project=${COMPOSE_PROJECT}`);

function inspected(id) {
  try {
    return JSON.parse(docker("inspect", id));
  } catch (e) {
    const gone = new RegExp(`no such object: ${id}\\b`, "i");
    if (gone.test(String(e.stderr))) return [];
    throw e;
  }
}

export function shop() {
  return Object.fromEntries(
    shopContainers()
      .flatMap(inspected)
      .map((c) => [
        c.Config.Labels["com.docker.compose.service"],
        { id: c.Id, running: c.State.Running, startedAt: c.State.StartedAt },
      ]),
  );
}

function edgeState() {
  try {
    const [c] = JSON.parse(docker("inspect", EDGE));
    return `${c.Id}@${c.State.StartedAt}`;
  } catch {
    return null;
  }
}

function hosts(edgeDir) {
  const dir = path.join(edgeDir, "dynamic");
  const found = new Set();
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    for (const [, host] of text.matchAll(/Host\(`([^`]+)`\)/g))
      if (host.includes(SHOP)) found.add(host);
  }
  return [...found];
}

const quiet = (...args) =>
  spawnSync("docker", args, { encoding: "utf8", timeout: 20000 }).status === 0;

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

const byName = (host) => {
  const from = shop()[WORKER]?.id;
  return (
    !!from && quiet("exec", from, "wget", "-q", "-O-", `http://${host}/ping`)
  );
};

const settled = async (ctx, ok) =>
  (await ctx.until(ok, 60000, 1000).then(
    () => ok(),
    () => false,
  )) === true;

const state = () => {
  const s = shop();
  return {
    worker: !!s[WORKER]?.running,
    cache: !!s[CACHE]?.running,
    workerStarted: s[WORKER]?.startedAt ?? null,
    cacheStarted: s[CACHE]?.startedAt ?? null,
    edge: edgeState(),
  };
};

async function journey(ctx, door) {
  const out = { steps: {} };
  const step = async (name, act, done) => {
    const result = await act();
    await settled(ctx, () => done(state()));
    out.steps[name] = { ...result, ...state() };
  };
  await step("up", door.up, (s) => s.worker && s.cache);
  const before = out.steps.up.workerStarted;
  await step(
    "restart",
    door.restart,
    (s) => s.worker && s.workerStarted !== before,
  );
  await step("down", door.down, (s) => !s.worker && !s.cache);
  return out;
}

const passed = (j, edge) => {
  const { up, restart, down } = j?.steps ?? {};
  return !!(
    up &&
    restart &&
    down &&
    [up, restart, down].every((s) => s.code === 0 && s.edge === edge) &&
    up.worker &&
    up.cache &&
    restart.worker &&
    restart.workerStarted !== up.workerStarted &&
    restart.cacheStarted === up.cacheStarted &&
    !down.worker &&
    !down.cache
  );
};

const cliDoor = (d, cwd) => {
  const one =
    (...args) =>
    () =>
      cli(d, cwd, ...args);
  const set = [`${SHOP}/${WORKER}`, `${SHOP}/${CACHE}`];
  return {
    up: one("up", WS, ...set),
    restart: one("restart", WS, `${SHOP}/${WORKER}`),
    down: one("down", WS, ...set),
  };
};

function toolDoor(d, agent) {
  const bin = path.join(d.o.bed, "bin/den-gate");
  const call = async (tool, service) => {
    const args = JSON.stringify({ repo: SHOP, workspace: WS, service });
    const r = await agent.sh(`${bin} mcp --call ${tool} '${args}'`, 180000);
    const said = String(r.err || r.out || "").slice(-400);
    return { code: r.status, said: `${tool} ${service}: ${said}` };
  };
  const each = (tool) => async () => {
    const said = [];
    let code = 0;
    for (const service of [WORKER, CACHE]) {
      const one = await call(tool, service);
      said.push(one.said);
      if (one.code !== 0) code = one.code;
    }
    return { code, said };
  };
  return {
    up: each("service_up"),
    restart: () => call("service_restart", WORKER),
    down: each("service_down"),
  };
}

const click = (page, selector) =>
  page.locator(selector).click({ timeout: 180000 });
const cardButton = (cmd) =>
  `.cmd-btn[data-repo="${SHOP}"][data-service="${CACHE}"][data-cmd="${cmd}"]`;

function pageAnswers(page) {
  const seen = [];
  page.on("response", (r) => {
    const url = new URL(r.url());
    if (url.pathname !== "/api/service/exec") return;
    const q = url.searchParams;
    const entry = {
      cmd: q.get("cmd"),
      service: q.get("service"),
      status: r.status(),
    };
    seen.push(entry);
    r.text().then(
      (text) => (entry.said = String(text).slice(-300)),
      () => {},
    );
  });
  return seen;
}

function pageDoor(page) {
  const act = (run) => async () => {
    try {
      await run();
      return { code: 0 };
    } catch (e) {
      return answer(1, e?.message);
    }
  };
  return {
    up: act(() => click(page, cardButton("up"))),
    restart: act(async () => {
      await click(page, `[data-svpanel-open="${SHOP}/${WORKER}"]`);
      await click(page, '[data-svx="restart"]');
      await click(page, '[data-svx="close"]');
    }),
    down: act(() => click(page, cardButton("down"))),
  };
}

async function pagesJourney(d, which) {
  let answers = [];
  try {
    const { page } = await d.signedIn(which);
    answers = pageAnswers(page);
    await d.goto(page, "/services");
    return { ...(await journey(d, pageDoor(page))), answers };
  } catch (e) {
    return { error: String(e?.message ?? e).slice(-300), answers };
  }
}

function refusedUp(peer, owner, outside, edgeDir) {
  const stray = `${ORG}-stray`;
  try {
    docker(
      "run",
      "-d",
      "--name",
      stray,
      "--label",
      `com.docker.compose.project=${COMPOSE_PROJECT}`,
      IMAGE,
    );
    const refused = cli(peer, outside, "stack", "up", SHOP);
    const claim = path.join(edgeDir, "claims", `${SHOP}.json`);
    const other = cli(owner, outside, "stack", "up", SHOP);
    return {
      refused: refused.code !== 0,
      said: refused.said,
      claimLeft: fs.existsSync(claim),
      hosts: hosts(edgeDir),
      otherTaken: String(other.said ?? "").includes("stack_claim.stack_taken"),
    };
  } catch (e) {
    return { error: String(e?.message ?? e).slice(-300) };
  } finally {
    quiet("rm", "-f", stray);
  }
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
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "gate-2465-outside-"));
  const url = remote(
    path.join(owner.o.bed, "remotes"),
    `.${peer.o.productName}.yml`,
  );
  const ownerUrl = remote(
    path.join(peer.o.bed, "remotes"),
    `.${owner.o.productName}.yml`,
  );
  const add = (d, repo) =>
    readJson(
      d.cli(["repo", "add", repo, "-w", WS, "--json"], { timeout: 120000 }),
      "repo add",
    );
  const s = { owner, peer, edgeDir, outside };
  s.added = { peer: add(peer, url), owner: add(owner, ownerUrl) };
  s.edgeUp = cli(owner, outside, "edge", "up");
  return s;
}

export async function run(ctx, s) {
  if (s.skip) return { skip: s.skip };
  const { owner, peer, edgeDir, outside } = s;
  const edge = edgeState();
  const out = { edgeUp: s.edgeUp, edge };

  const up = cli(peer, outside, "stack", "up", SHOP);
  const mine = hosts(edgeDir);
  const host = mine[0];
  out.up = { ...up, ...state(), hosts: mine };
  out.routed = !!host && (await settled(peer, () => throughEdge(host)));
  out.named = !!host && (await settled(peer, () => byName(host)));

  const held = shop();
  const second = cli(owner, outside, "stack", "up", SHOP);
  out.second = {
    ...second,
    refusedAs: String(second.said ?? "").includes("stack_claim.stack_taken"),
    namesOwner: String(second.said ?? "").includes(path.basename(peer.o.bed)),
    untouched:
      shop()[WORKER]?.id === held[WORKER]?.id &&
      shop()[WORKER]?.startedAt === held[WORKER]?.startedAt,
    hosts: hosts(edgeDir),
    edge: edgeState(),
  };

  const restart = cli(peer, outside, "stack", "restart", SHOP);
  await settled(peer, () => state().worker && state().cache);
  out.restart = { ...restart, ...state() };
  out.routedAfterRestart =
    !!host && (await settled(peer, () => throughEdge(host)));

  const down = cli(peer, outside, "stack", "down", SHOP);
  out.down = { ...down, ...state(), hosts: hosts(edgeDir) };
  out.gone = !!host && (await settled(peer, () => !throughEdge(host)));

  out.refusedUp = refusedUp(peer, owner, outside, edgeDir);

  out.cli = await journey(peer, cliDoor(peer, outside));

  out.pages = {};
  for (const which of BROWSERS)
    out.pages[which] = await pagesJourney(peer, which);

  const asker = peer.agent(ASKER.id, { workspace: ASKER.workspace });
  s.asker = asker;
  const started = asker.start();
  out.agentStart = started.code;
  await asker.running(30000);
  if (asker.state() === "running")
    out.tools = await journey(peer, toolDoor(peer, asker));
  else out.agentSaid = String(started.all ?? "").slice(-300);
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
  const same = (s) => !!r.edge && s?.edge === r.edge;
  const ran = (s) => s?.code === 0 && same(s);
  return [
    row(
      clauses[0],
      r.edgeUp?.code === 0 && [r.up, r.restart, r.down].every(ran),
      { edgeUp: r.edgeUp, up: r.up, restart: r.restart, down: r.down },
    ),
    row(
      clauses[1],
      r.routed && r.routedAfterRestart && r.gone && !r.down?.hosts?.length,
      {
        hosts: r.up?.hosts,
        routed: r.routed,
        afterRestart: r.routedAfterRestart,
        gone: r.gone,
        left: r.down?.hosts,
      },
    ),
    row(
      clauses[2],
      r.second &&
        r.second.code !== 0 &&
        r.second.refusedAs &&
        r.second.namesOwner &&
        r.second.untouched &&
        same(r.second),
      r.second,
    ),
    row(clauses[3], r.named, { named: r.named, hosts: r.up?.hosts }),
    row(
      clauses[4],
      passed(r.cli, r.edge) &&
        passed(r.tools, r.edge) &&
        BROWSERS.every((which) => passed(r.pages?.[which], r.edge)),
      {
        cli: r.cli,
        tools: r.tools,
        pages: r.pages,
        agentStart: r.agentStart,
        said: r.agentSaid,
      },
    ),
    row(
      clauses[5],
      r.refusedUp?.refused &&
        !r.refusedUp.claimLeft &&
        !r.refusedUp.hosts?.length &&
        !r.refusedUp.otherTaken,
      r.refusedUp,
    ),
  ];
}

export async function teardown(ctx, s) {
  if (!s?.owner) return;
  try {
    const left = [...shopContainers(), ...ids("--filter", `name=^${EDGE}$`)];
    if (left.length) docker("rm", "-f", ...left);
    for (const net of [`${COMPOSE_PROJECT}_default`, EDGE])
      quiet("network", "rm", net);
    fs.rmSync(s.outside, { recursive: true, force: true });
    if (s.asker?.state()) s.asker.stop();
  } finally {
    await s.peer.close();
    await s.owner.close();
  }
}
