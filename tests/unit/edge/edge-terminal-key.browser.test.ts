import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { Browser, Page } from "playwright";
import { parse, stringify } from "yaml";
import { DEFAULT_TRAEFIK_IMAGE } from "../../../src/edge/config.js";
import {
  EDGE_ORG_LABEL,
  EDGE_ROOT_LABEL,
  edgeCommand,
  edgeNames,
} from "../../../src/edge/render.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signedIn, type SignedIn } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { enText } from "../server/helpers/en-catalog.js";
import { until } from "../helpers/find.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import {
  dockerOk,
  dockerShareTmp,
  freePort,
  onHostFolder,
} from "./helpers/docker-edge.js";

const tag = `${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
const ORG = `keytest-${tag}`;
const CONTAINER = edgeNames(ORG).container;
const HOST = "acme.acme.localhost";
const KEY = "k";
const BREAK = process.env.DEN_EDGE_TEST_BREAK === "1";
const SHOTS = process.env.DEN_EDGE_TEST_SHOTS;

const DOCKER_EXPECTED = process.env.DEN_TEST_DOCKER === "only";
const RUNS = DOCKER_EXPECTED || dockerOk();
const withDocker = RUNS ? it : it.skip;
let tmp = "";
let shared = "";
let edgePort = 0;
let started = false;
let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

const url = (p: string) => `https://${HOST}:${edgePort}${p}`;
const edgeState = () => shared;
const dynamic = () => path.join(edgeState(), "dynamic");
const denRoute = () => {
  try {
    return fs.readFileSync(path.join(dynamic(), "000-den.yml"), "utf8");
  } catch {
    return "";
  }
};

async function personsShell(): Promise<string> {
  const host = await connectHost(sessionPaths(s!.stateDir).socket);
  const info = await host.start({
    name: "acme-north:shell",
    cwd: s!.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  await host.close();
  return info.ref.id;
}

async function approveOnThisMachine(
  owner: SignedIn,
  code: string,
): Promise<void> {
  const r = await fetch(`${s!.base}/api/web/approve`, {
    method: "POST",
    headers: {
      ...owner.headers,
      "x-den-approve-key": owner.approveKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({ code }),
  });
  expect(r.status).toBe(200);
}

function runEdge(): void {
  const cfg = {
    org: ORG,
    domain: "acme.localhost",
    aliases: [],
    image: DEFAULT_TRAEFIK_IMAGE,
    workspaces: [],
    routes: {},
    ports: { http: 0, https: edgePort },
    stateDir: edgeState(),
    tls: { strategy: "files", ca: null },
    tlsFrom: "explicit",
    httpsRedirect: false,
    dockerLabels: null,
    include: null,
    mounts: {},
    networks: [],
    args: [],
  } as unknown as EdgeConfig;
  execFileSync(
    "docker",
    [
      "run",
      "-d",
      "--name",
      CONTAINER,
      "-p",
      `127.0.0.1:${edgePort}:443`,
      "--add-host",
      "host.docker.internal:host-gateway",
      "--label",
      `${EDGE_ROOT_LABEL}=${fs.realpathSync(edgeState())}`,
      "--label",
      `${EDGE_ORG_LABEL}=${ORG}`,
      "-v",
      `${dynamic()}:/etc/edge/dynamic:ro`,
      DEFAULT_TRAEFIK_IMAGE,
      ...onHostFolder(edgeCommand(cfg)),
    ],
    { stdio: ["ignore", "ignore", "pipe"], timeout: 240_000 },
  );
  started = true;
}

function edgeSays(): string {
  const logs = spawnSync("docker", ["logs", "--tail", "15", CONTAINER], {
    encoding: "utf8",
    timeout: 60_000,
  });
  const rules = denRoute()
    .split("\n")
    .filter((l) => /rule:|url:|entryPoints|websecure|tls/.test(l))
    .join("\n");
  return `${logs.stdout}${logs.stderr}\n${rules}`;
}

async function routeToThisServer(): Promise<void> {
  const file = path.join(tmp, "dist", "config", "local", "user.yml");
  const user = parse(fs.readFileSync(file, "utf8")) as {
    web: Record<string, unknown>;
  };
  user.web.port = s!.port;
  await s!.webDown();
  const team = path.join(tmp, "dist", "config", "acme.yml");
  const config = parse(fs.readFileSync(team, "utf8")) as {
    edge: { org: string };
  };
  config.edge.org = ORG;
  fs.writeFileSync(team, stringify(config));
  fs.writeFileSync(file, stringify(user));
  await s!.webUp();
  const own = `url: http://host.docker.internal:${s!.port}`;
  await until(
    "an edge route that points at this test's server",
    async () => denRoute().includes(own),
    { timeout: 30_000 },
  );
}

function bridgeOnlyDocker(): Record<string, string> | undefined {
  if (!RUNS) return undefined;
  const real = execFileSync("sh", ["-c", "command -v docker"], {
    encoding: "utf8",
    timeout: 30_000,
  }).trim();
  const id = "[0-9a-f]".repeat(12);
  const reads = [
    '"network inspect bridge "*',
    `"ps --filter label=${EDGE_ROOT_LABEL}=${shared} "*`,
    `"inspect --type container ${CONTAINER} "`,
    `"inspect --type container "*" ${CONTAINER} "`,
    `"inspect --type container --format "*" "${id}*" "`,
  ].join("|");
  return {
    docker: `echo "$*" >> "$TMP/docker.log"\ncase "$* " in "events "*) exec ${real} "$@" --filter container=${CONTAINER};; ${reads}) exec ${real} "$@";; esac\necho "Error: No such object: $*" >&2\nexit 1`,
  };
}

function dockerAsked(): string {
  const log = path.join(tmp, "docker.log");
  return fs.existsSync(log)
    ? fs.readFileSync(log, "utf8").slice(-1500)
    : "docker_never_asked";
}

function breakTheTerminalRoute(): void {
  fs.writeFileSync(
    path.join(dynamic(), "zz-break.yml"),
    [
      "http:",
      "  routers:",
      "    broken-terminal:",
      "      entryPoints: [websecure]",
      `      rule: PathRegexp(\`^/api/sessions/[^/]+/io$\`)`,
      "      priority: 100000",
      "      service: nowhere",
      "      tls: {}",
      "  services:",
      "    nowhere:",
      "      loadBalancer:",
      "        servers:",
      "          - url: http://127.0.0.1:9",
      "",
    ].join("\n"),
  );
}

beforeAll(async () => {
  if (!RUNS) return;
  const pw = await import("playwright");
  browser = await launchBrowser(pw.chromium);
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-ek-")));
  shared = fs.realpathSync(dockerShareTmp("edge-key-"));
  fs.symlinkSync(shared, path.join(tmp, "edge-state"));
  edgePort = Number(process.env.DEN_EDGE_TEST_PORT) || (await freePort());
  fs.mkdirSync(dynamic(), { recursive: true });
  fs.writeFileSync(path.join(dynamic(), "edge.yml"), "# set up\n");
  s = await startAgentsPageServer({
    root: tmp,
    scripts: bridgeOnlyDocker(),
    userYml: [
      "web:",
      `  url: https://${HOST}:${edgePort}`,
      "  edge_unattested: local",
      "edge:",
      "  tls: { strategy: files }",
      `  ports: { https: ${edgePort} }`,
      "",
    ].join("\n"),
  });
  await until(
    "Den's edge route with its proof",
    async () => denRoute().includes("X-Den-Edge-Proof"),
    { timeout: 30_000 },
  );
  await routeToThisServer();
  if (BREAK) breakTheTerminalRoute();
  runEdge();
}, 300_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
  if (started)
    execFileSync("docker", ["rm", "-f", CONTAINER], {
      stdio: "ignore",
      timeout: 60_000,
    });
  await s?.stop();
  for (const dir of [tmp, shared])
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
}, 120_000);

async function signedInThroughEdge(): Promise<Page> {
  const ctx = await browser!.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const [latest] = (await (await fetch(`${s!.base}/api/changelog`)).json()) as {
    version: string;
  }[];
  await ctx.addInitScript(
    (v) => {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    },
    String(latest?.version ?? ""),
  );
  const p = await ctx.newPage();
  await until(
    `the edge to answer at ${url("/api/health")}`,
    async () => {
      const r = await p.goto(url("/api/health"));
      if (!r) return false;
      if ([404, 421, 502, 504].includes(r.status()))
        throw new Error(`status ${r.status()}`);
      return true;
    },
    { timeout: 60_000, every: 300 },
  ).catch((e: Error) => {
    throw new Error(
      `${e.message}\n${edgeSays()}\n${dockerAsked()}\n${s!.log().slice(-1500)}`,
    );
  });
  const owner = await signedIn(s!.stateDir, s!.base);
  await p.goto(url("/auth?c=expired"));
  const asked = p.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/signin/code" &&
      r.request().method() === "POST",
  );
  await p.getByRole("button", { name: enText("err.signin.pairStart") }).click();
  const { code } = (await (await asked).json()) as { code: string };
  const left = p.waitForURL((u) => u.pathname === "/", { timeout: 30_000 });
  await approveOnThisMachine(owner, code);
  await until(
    "the browser to be signed in through the edge",
    async () =>
      (await p.context().cookies()).some((c) =>
        c.name.startsWith("__Host-den_session_"),
      ),
    { timeout: 30_000 },
  );
  await left;
  return p;
}

describe("a key typed in a browser reaches the terminal through the edge", () => {
  withDocker(
    "Chromium, by the edge name, through a real Traefik over HTTPS",
    async () => {
      const id = await personsShell();
      const pty = s!.made.at(-1)!;
      pty.emit("ready\r\n$ ");
      const p = await signedInThroughEdge();
      expect(new URL(p.url()).pathname).toBe("/");
      const sockets: string[] = [];
      p.on("websocket", (w) => sockets.push(w.url()));
      const pane = p.locator(`section[data-id="${id}"]`);
      await p.goto(url(`/terminals?project=north&open=${id}`));
      await pane.filter({ hasText: "ready" }).waitFor({ timeout: 20_000 });
      const before = pty.writes.length;
      const got = () =>
        Buffer.concat(pty.writes.slice(before)).toString("latin1");
      await pane.click();
      await p.keyboard.press(KEY);
      await until("a key to reach the terminal", async () => got().length > 0, {
        timeout: 10_000,
      });
      expect(got()).toBe(KEY);
      expect(
        sockets.map((u) => new URL(u)).map((u) => `${u.origin}${u.pathname}`),
      ).toContain(`wss://${HOST}:${edgePort}/api/sessions/${id}/io`);
      process.stdout.write(`edge-docker:\n${dockerAsked()}\n`);
      process.stdout.write(
        `edge-key: terminal ${id} received ${JSON.stringify(got())} from ${url("")}\n`,
      );
      if (SHOTS) {
        await pane.filter({ hasText: `$ ${KEY}` }).waitFor({ timeout: 10_000 });
        fs.mkdirSync(SHOTS, { recursive: true });
        await p.screenshot({ path: path.join(SHOTS, "edge-terminal-key.png") });
      }
    },
    90_000,
  );
});
