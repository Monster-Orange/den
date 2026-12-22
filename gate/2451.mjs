/* eslint-env node */
import { execFileSync, spawn, spawnSync } from "child_process";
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
export const timeoutMs = 1500000;
const STEP_MS = 90000;
const EDGE = "gate2451-edge";
const left = (deadline) => Math.max(1000, deadline - Date.now());

const WS = "proj-gate";
const API = "gate2451-api";
const SHOP = "gate2451-shop";
const WORKER = "worker";
const CACHE = "cache";
const IMAGE = "traefik:v3.7.17";
const COMPOSE_PROJECT = `${SHOP}-${WS}`;
const ASKER = { id: "gate2451-asker", workspace: WS };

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

const PERSONA = `---
name: tester
description: runs the core journey for the release check
---
Wait for what you are asked to do.
`;

function distribution(root, name) {
  const bin = path.join(root, "bin", name);
  if (!fs.existsSync(bin)) fs.symlinkSync("den-gate", bin);
  fs.mkdirSync(path.join(root, "personas"), { recursive: true });
  fs.writeFileSync(path.join(root, "personas", "tester.md"), PERSONA);
  fs.appendFileSync(
    path.join(root, "config", `${name}.yml`),
    "edge:\n  org: gate2451\n  domain: gate2451.localhost\n  tls: none\nagents:\n  persona_packs: [personas]\n",
  );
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
entrypoint: ${CACHE}
services:
  ${WORKER}: {}
  ${CACHE}: {}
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

function inspected(id) {
  const r = spawnSync("docker", ["inspect", id], { encoding: "utf8" });
  if (r.status === 0) return JSON.parse(r.stdout);
  if (!containers().includes(id)) return [];
  throw new Error(
    `docker inspect: ${r.stderr || r.error?.message || r.status}`,
  );
}

function stackState() {
  const rows = containers().flatMap(inspected);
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

async function journey(d, apiDir, door, log) {
  const out = { steps: {} };
  const step = async (name, act, done) => {
    const started = Date.now();
    const deadline = started + STEP_MS;
    try {
      const result = await act(deadline);
      const waitedMs = await d.until(
        () => done(state(apiDir)),
        left(deadline),
        500,
      );
      out.steps[name] = {
        ...result,
        ...door.refusal?.(),
        waitedMs,
        ...state(apiDir),
      };
    } finally {
      log(name, Date.now() - started);
    }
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

const OK = {
  up: (s) => s.api && s.worker && s.cache,
  restart: (s, { up }) =>
    s.worker &&
    s.workerStarted !== up?.workerStarted &&
    s.cacheStarted === up?.cacheStarted,
  down: (s) => !s.api && !s.worker && !s.cache,
};

const failed = (j) =>
  Object.keys(OK).filter((name) => {
    const s = j?.steps?.[name];
    return !(s && s.code === 0 && OK[name](s, j.steps));
  });

const passed = (j) => failed(j).length === 0;

const answer = (code, text) =>
  code === 0 ? { code } : { code, said: String(text ?? "").slice(-300) };

function cliDoor(bed, env) {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "gate-2451-outside-"));
  const run =
    (...args) =>
    (deadline) => {
      const r = spawnSync(path.join(bed, "bin/den-gate"), args, {
        cwd: outside,
        env,
        encoding: "utf8",
        timeout: left(deadline),
        input: "",
      });
      return answer(r.status, r.stderr || r.stdout);
    };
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
  const call = async (deadline, tool, repo, service) => {
    const args = JSON.stringify({
      repo,
      workspace: WS,
      ...(service ? { service } : {}),
    });
    const r = await agent.sh(
      `${bin} mcp --call ${tool} '${args}'`,
      left(deadline),
    );
    return {
      code: r.status,
      said: String(`${r.out ?? ""}${r.err ?? ""}`).slice(-200),
    };
  };
  const each = (tool) => async (deadline) => {
    let code = 0;
    const said = [];
    for (const [repo, service] of [[API], [SHOP, WORKER], [SHOP, CACHE]]) {
      const one = await call(deadline, tool, repo, service);
      if (one.code !== 0) code = one.code;
      said.push(one.said);
    }
    return { code, said };
  };
  return {
    up: each("service_up"),
    restart: (deadline) => call(deadline, "service_restart", SHOP, WORKER),
    down: each("service_down"),
  };
}

const BROWSERS = ["chromium", "webkit"];
const click = (page, selector, deadline) =>
  page.locator(selector).click({ timeout: left(deadline) });
const cardButton = (repo, service, cmd) =>
  `.cmd-btn[data-repo="${repo}"][data-service="${service}"][data-cmd="${cmd}"]`;

function pageDoor(page) {
  let refused = [];
  page.on("response", (r) => {
    if (r.url().includes("/api/service/exec") && r.status() !== 200)
      refused.push(r.status());
  });
  const act = (run) => async (deadline) => {
    refused = [];
    try {
      await run(deadline);
      return { code: 0 };
    } catch (e) {
      return answer(1, e?.message);
    }
  };
  const each = (cmd) =>
    act(async (deadline) => {
      await click(page, cardButton(API, API, cmd), deadline);
      await click(page, cardButton(SHOP, CACHE, cmd), deadline);
    });
  return {
    refusal: () => (refused.length ? answer(1, `exec ${refused}`) : {}),
    up: each("up"),
    restart: act(async (deadline) => {
      await click(page, `[data-svpanel-open="${SHOP}/${WORKER}"]`, deadline);
      await click(page, '[data-svx="restart"]', deadline);
      await click(page, '[data-svx="close"]', deadline);
    }),
    down: each("down"),
  };
}

async function pagesJourney(d, apiDir, which, log) {
  try {
    const { page } = await d.signedIn(which);
    await d.goto(page, "/services");
    return await journey(d, apiDir, pageDoor(page), log);
  } catch (e) {
    return { error: String(e?.message ?? e).slice(-300) };
  }
}

function auditRows(home) {
  try {
    const rows = fs
      .readFileSync(path.join(home, "audit.jsonl"), "utf8")
      .split("\n")
      .filter((l) => /test-operator|fixture-scope|test-install/.test(l))
      .filter((l) => !l.includes("/api/sessions/helpers"))
      .map((l) => l.slice(0, 200));
    return [...rows.slice(0, 2), ...rows.slice(-4)];
  } catch (e) {
    return [e.code ?? "unreadable"];
  }
}

function marks(o) {
  const peek = (file, n) => {
    try {
      return fs.readFileSync(file, "utf8").slice(0, n);
    } catch (e) {
      return e.code ?? "unreadable";
    }
  };
  const has = (f) => fs.existsSync(path.join(o.denHome, f));
  return {
    webOwner: has("web-owner.json"),
    record: peek(path.join(o.denHome, "test-install.created"), 8),
    fixtureKey: has("fixture-person.key"),
    configMark: /test_install:\s*true/.test(
      peek(path.join(o.bed, "config", `${o.productName}.yml`), 4000),
    ),
    names: fs
      .readdirSync(o.denHome)
      .filter((n) => /owner|install|web|secret/.test(n))
      .join(","),
  };
}

async function cliAsk(d, cwd, asker, text) {
  const since = Date.now();
  const child = spawn(
    path.join(d.o.bed, "bin/den-gate"),
    ["sessions", "attach", `${ASKER.workspace}:${ASKER.id}`],
    { cwd, env: d.o.env, stdio: ["pipe", "ignore", "pipe"] },
  );
  let said = "";
  let status;
  child.stderr.on("data", (chunk) => (said += chunk));
  child.stdin.on("error", () => {});
  child.on("error", (e) => (said += e.message));
  child.on("close", (code) => (status = code));
  await d.until(() => said.length > 0 || status !== undefined, 30000);
  child.stdin.write(`${text}\r`);
  const typedMs = await d.until(
    () => asker.typed({ since }).some((k) => k.text.includes(text)),
    20000,
  );
  child.stdin.end();
  await d.until(() => status !== undefined, 30000);
  if (status === undefined) child.kill();
  return { attach: answer(status, said), attachTypedMs: typedMs };
}

const lines = (...args) =>
  docker(...args)
    .split("\n")
    .filter(Boolean);

function clearLeftovers(log) {
  const quietly = (...args) => {
    const r = spawnSync("docker", args, { encoding: "utf8" });
    if (r.status !== 0) log(`docker ${args.join(" ")}: ${r.stderr.trim()}`);
  };
  const ids = [
    ...lines("ps", "-aq", "--filter", `name=^${EDGE}$`),
    ...containers(),
  ];
  if (ids.length) quietly("rm", "-f", ...ids);
  const nets = lines(
    "network",
    "ls",
    "-q",
    "--filter",
    `label=com.docker.compose.project=${COMPOSE_PROJECT}`,
  );
  if (nets.length) quietly("network", "rm", ...nets);
  quietly("network", "rm", EDGE);
  quietly("volume", "rm", `${EDGE}-live`);
}

const logger = (ctx) => (text) => ctx.log?.(`2451 ${text}`);

function release(d) {
  const r = d.cli(["stack", "release", SHOP], { timeout: 120000 });
  return {
    code: r.code,
    said: String(r.all ?? "")
      .trim()
      .slice(-300),
  };
}

export async function setup(ctx) {
  if (!ctx.den2) return { skip: "needs-den2" };
  const d = await ctx.den2({ product: { testInstall: true } });
  const s = { d };
  const name = d.o.productName;
  distribution(d.o.bed, name);
  const log = logger(ctx);
  clearLeftovers(log);
  const freed = release(d);
  log(`stack release: ${freed.said}`);
  if (freed.code !== 0) throw new Error(`stack release ${SHOP}: ${freed.said}`);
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
  const log = logger(ctx);
  const timed = (door) => (name, ms) => log(`${door}/${name} ${ms}ms`);
  const cli = cliDoor(d.o.bed, d.o.env);
  s.outside = cli.outside;
  out.cli = await journey(d, apiDir, cli, timed("cli"));

  out.pages = {};
  for (const which of BROWSERS)
    out.pages[which] = await pagesJourney(
      d,
      apiDir,
      which,
      timed(`pages-${which}`),
    );

  const asker = d.agent(ASKER.id, { workspace: ASKER.workspace });
  s.asker = asker;
  const started = asker.start();
  out.agentStart = started.code;
  out.agentRunMs = await asker.running(30000);
  if (asker.state() !== "running") {
    out.agentSaid = String(started.all ?? "").slice(-300);
    return out;
  }
  out.tools = await journey(d, apiDir, toolDoor(d, asker), timed("tools"));
  const after = release(d);
  log(`stack release after the last stop: ${after.said}`);
  out.claimAfter = { code: after.code, held: after.said.includes("\u2713") };

  const since = Date.now();
  const said = await d.fetch(
    `/api/workspaces/${ASKER.workspace}/agents/${ASKER.id}/say`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "gate-2451-ask" }),
    },
  );
  out.sayStatus = said.status;
  if (said.status !== 200) {
    out.saySaid = JSON.stringify(said.body ?? null).slice(0, 300);
    out.sayAudit = auditRows(d.o.denHome);
    out.sayHome = marks(d.o);
    const fx = await d.fetch("/api/web/fixture-person");
    out.sayFixture = JSON.stringify(fx.body ?? null).slice(0, 200);
  }
  out.sayTypedMs = await d.until(
    () => asker.typed({ since }).some((k) => k.text.includes("gate-2451-ask")),
    20000,
  );

  Object.assign(out, await cliAsk(d, s.outside, asker, "gate-2451-cli-ask"));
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
    row(clauses[1], passed(r.cli), { failed: failed(r.cli), ...r.cli }),
    row(
      clauses[2],
      passed(r.tools) && r.claimAfter?.code === 0 && !r.claimAfter.held,
      {
        failed: failed(r.tools),
        claimAfter: r.claimAfter,
        start: r.agentStart,
        said: r.agentSaid,
        ...r.tools,
      },
    ),
    row(clauses[3], r.sayStatus === 200 && r.sayTypedMs !== null, {
      start: r.agentStart,
      said: r.agentSaid,
      status: r.sayStatus,
      refused: r.saySaid,
      audit: r.sayAudit,
      marks: r.sayHome,
      fixture: r.sayFixture,
      typedMs: r.sayTypedMs,
    }),
    row(clauses[4], r.attach?.code === 0 && r.attachTypedMs !== null, {
      start: r.agentStart,
      said: r.agentSaid,
      ...r.attach,
      typedMs: r.attachTypedMs,
    }),
    row(
      clauses[5],
      BROWSERS.every((which) => passed(r.pages?.[which])),
      {
        failed: BROWSERS.flatMap((which) =>
          failed(r.pages?.[which]).map((name) => `${which}/${name}`),
        ),
        ...r.pages,
      },
    ),
  ];
}

export async function teardown(ctx, s) {
  if (s?.skip) return;
  try {
    clearLeftovers(logger(ctx));
    if (s?.outside) fs.rmSync(s.outside, { recursive: true, force: true });
    if (s?.asker?.state()) s.asker.stop();
  } finally {
    await s?.d?.close();
  }
}
