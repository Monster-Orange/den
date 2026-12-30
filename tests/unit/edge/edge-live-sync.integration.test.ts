import { afterAll, describe, expect, it } from "@jest/globals";
import { execFile, execFileSync, spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import type { AddressInfo } from "net";
import { DEFAULT_TRAEFIK_IMAGE } from "../../../src/edge/config.js";
import { beginWatch, settleWatches } from "../../../src/edge/provider-check.js";
import {
  pendingCopy,
  safeSyncRoutes,
  syncLiveRoutes,
} from "../../../src/edge/live-sync.js";
import {
  createCopyRetry,
  edgeIsRunning,
} from "../../../src/edge/live-sync-timer.js";
import { edgeCommand, renderEdgeDynamic } from "../../../src/edge/render.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import {
  dockerOk,
  dockerShareTmp,
  publishedPort,
} from "./helpers/docker-edge.js";

const NAME = `den-test-edge-live-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;

let started = false;
let dir = "";
const upstream = http.createServer((_req, res) => res.end("ok"));

afterAll(async () => {
  if (started)
    spawnSync("docker", ["rm", "-f", NAME], {
      stdio: "ignore",
      timeout: 60_000,
    });
  await new Promise<void>((r) => upstream.close(() => r()));
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}, 90_000);

const VOL = `${NAME}-live`;
const WINDOW_MS = 3000;

const probe = (port: number, h: string) =>
  new Promise<number>((resolve) => {
    http
      .get(
        { host: "127.0.0.1", port, agent: false, headers: { host: h } },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      )
      .on("error", () => resolve(0));
  });

const route = (n: string, up: number, extra: string[] = []) =>
  [
    "http:",
    "  routers:",
    `    ${n}:`,
    "      entryPoints: [web]",
    `      rule: Host(\`${n}.empty.localhost\`)`,
    `      service: ${n}`,
    ...extra,
    "  services:",
    `    ${n}:`,
    "      loadBalancer:",
    "        servers:",
    `          - url: http://host.docker.internal:${up}`,
    "",
  ].join("\n");

async function until(
  port: number,
  host: string,
  want: (s: number) => boolean,
  capMs: number,
): Promise<number> {
  const t0 = Date.now();
  while (!want(await probe(port, host)) && Date.now() - t0 < capMs)
    await new Promise((r) => setTimeout(r, 100));
  return Date.now() - t0;
}

const cfgFor = (stateDir: string): EdgeConfig =>
  ({
    org: "empty",
    domain: "empty.localhost",
    aliases: [],
    image: DEFAULT_TRAEFIK_IMAGE,
    workspaces: [],
    routes: {},
    ports: null,
    stateDir,
    tls: { strategy: "none" },
    tlsFrom: "explicit",
    httpsRedirect: false,
    dockerLabels: null,
    include: null,
    mounts: {},
    networks: [],
    args: [],
  }) as unknown as EdgeConfig;

function runEdge(cfg: EdgeConfig, oldSpec = false): number {
  execFileSync(
    "docker",
    [
      "run",
      "-d",
      "--name",
      NAME,
      "-p",
      `127.0.0.1::80`,
      "--add-host",
      "host.docker.internal:host-gateway",
      "-v",
      `${path.join(dir, "dynamic")}:/etc/edge/dynamic:ro`,
      ...(oldSpec ? [] : ["-v", `${VOL}:/etc/edge/live`]),
      DEFAULT_TRAEFIK_IMAGE,
      ...(oldSpec
        ? edgeCommand(cfg).map((a) =>
            a.replace("/etc/edge/live", "/etc/edge/dynamic"),
          )
        : edgeCommand(cfg)),
    ],
    { stdio: "ignore", timeout: 180_000 },
  );
  return publishedPort(NAME, 80);
}

afterAll(() => {
  spawnSync("docker", ["rm", "-f", NAME], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    stdio: "ignore",
  });
  spawnSync("docker", ["volume", "rm", "-f", VOL], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    stdio: "ignore",
  });
});

describe("the edge reads a volume that Den fills through exec (issue 2408)", () => {
  it("a new route, an edit and a removal take effect with no restart, inside the window", async () => {
    if (!dockerOk()) return;
    await new Promise<void>((r) => upstream.listen(0, "0.0.0.0", r));
    const up = (upstream.address() as AddressInfo).port;
    let port = 0;
    dir = dockerShareTmp("edge-live-");
    const cfg = cfgFor(dir);
    const dyn = path.join(dir, "dynamic");
    fs.mkdirSync(dyn);
    fs.writeFileSync(path.join(dyn, "000-den.yml"), renderEdgeDynamic(cfg));
    fs.writeFileSync(path.join(dyn, "stack-first.yml"), route("first", up));
    execFileSync("docker", ["volume", "create", VOL], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    started = true;
    port = runEdge(cfg);
    expect(syncLiveRoutes(NAME, dir)).toBe("synced");
    expect(
      await until(
        port,
        "first.empty.localhost",
        (s) => s === 502 || s === 200,
        20_000,
      ),
    ).toBeLessThan(20_000);

    fs.writeFileSync(path.join(dyn, "stack-second.yml"), route("second", up));
    syncLiveRoutes(NAME, dir);
    expect(
      await until(
        port,
        "second.empty.localhost",
        (s) => s !== 404 && s !== 0,
        20_000,
      ),
    ).toBeLessThan(WINDOW_MS);

    fs.writeFileSync(path.join(dyn, "stack-second.yml"), route("secondb", up));
    syncLiveRoutes(NAME, dir);
    expect(
      await until(
        port,
        "secondb.empty.localhost",
        (s) => s !== 404 && s !== 0,
        20_000,
      ),
    ).toBeLessThan(WINDOW_MS);

    fs.rmSync(path.join(dyn, "stack-second.yml"));
    syncLiveRoutes(NAME, dir);
    expect(
      await until(port, "secondb.empty.localhost", (s) => s === 404, 20_000),
    ).toBeLessThan(WINDOW_MS);
  }, 240_000);

  it("a recreated edge still has its routes, and a stopped edge loses nothing", async () => {
    if (!started) return;
    let port = 0;
    const cfg = cfgFor(dir);
    spawnSync("docker", ["rm", "-f", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = runEdge(cfg);
    syncLiveRoutes(NAME, dir);
    expect(
      await until(
        port,
        "first.empty.localhost",
        (s) => s !== 404 && s !== 0,
        20_000,
      ),
    ).toBeLessThan(20_000);
    execFileSync("docker", ["stop", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    fs.writeFileSync(
      path.join(dir, "dynamic", "stack-while-stopped.yml"),
      route("whilestopped", 9),
    );
    expect(syncLiveRoutes(NAME, dir)).toBe("not-running");
    expect(
      fs.existsSync(path.join(dir, "dynamic", "stack-while-stopped.yml")),
    ).toBe(true);
    execFileSync("docker", ["start", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = publishedPort(NAME, 80);
    syncLiveRoutes(NAME, dir);
    expect(
      await until(
        port,
        "whilestopped.empty.localhost",
        (s) => s !== 404 && s !== 0,
        20_000,
      ),
    ).toBeLessThan(20_000);
  }, 240_000);

  it("an edge from before the upgrade (reads the host folder) is replaced and the same files are served", async () => {
    if (!started) return;
    let port = 0;
    const cfg = cfgFor(dir);
    spawnSync("docker", ["rm", "-f", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    spawnSync("docker", ["volume", "rm", "-f", VOL], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = runEdge(cfg, true);
    expect(
      await until(
        port,
        "first.empty.localhost",
        (s) => s !== 404 && s !== 0,
        20_000,
      ),
    ).toBeLessThan(20_000);
    const cut = Date.now();
    spawnSync("docker", ["rm", "-f", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    execFileSync("docker", ["volume", "create", VOL], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = runEdge(cfg);
    const copyAt = Date.now();
    syncLiveRoutes(NAME, dir);
    expect(
      await until(
        port,
        "first.empty.localhost",
        (s) => s !== 404 && s !== 0,
        20_000,
      ),
    ).toBeLessThan(20_000);
    console.warn(
      `2408 first-edge-up gap: old edge removed to route answering ${Date.now() - cut} ms; new edge started to copy done ${Date.now() - copyAt} ms`,
    );
  }, 240_000);

  it("a file only Traefik refuses is moved out and synced, and the others keep answering with no restart", async () => {
    if (!started) return;
    let port = 0;
    const cfg = cfgFor(dir);
    spawnSync("docker", ["rm", "-f", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = runEdge(cfg);
    syncLiveRoutes(NAME, dir);
    const bad = "stack-bad2.yml";
    const watch = beginWatch({ stateDir: dir, container: NAME, file: bad });
    fs.writeFileSync(
      path.join(dir, "dynamic", bad),
      route("bad", 9, ["      noSuchField: 1"]),
    );
    syncLiveRoutes(NAME, dir);
    const errors = settleWatches([watch], { windowMs: 8000 });
    expect(errors.map((e) => e.code)).toEqual(["stack_routes.traefik_error"]);
    expect(fs.existsSync(path.join(dir, "rejected", bad))).toBe(true);
    expect(
      await until(
        port,
        "first.empty.localhost",
        (s) => s !== 404 && s !== 0,
        20_000,
      ),
    ).toBeLessThan(20_000);
  }, 240_000);

  it("an edge from the previous version (no live folder) keeps working: the copy reports old-edge and nothing throws", async () => {
    if (!started) return;
    let port = 0;
    const cfg = cfgFor(dir);
    spawnSync("docker", ["rm", "-f", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = runEdge(cfg, true);
    expect(
      syncLiveRoutes(
        NAME,
        dir,
        undefined,
        5,
        () => {},
        () => {},
      ),
    ).toBe("old-edge");
    expect(
      await until(
        port,
        "first.empty.localhost",
        (s) => s !== 404 && s !== 0,
        20_000,
      ),
    ).toBeLessThan(20_000);
  }, 240_000);

  it("two copies at once from different processes leave every route live", async () => {
    if (!started) return;
    let port = 0;
    const cfg = cfgFor(dir);
    spawnSync("docker", ["rm", "-f", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = runEdge(cfg);
    fs.writeFileSync(path.join(dir, "dynamic", "stack-p1.yml"), route("p1", 1));
    fs.writeFileSync(path.join(dir, "dynamic", "stack-p2.yml"), route("p2", 2));
    const entry = path.resolve(__dirname, "../../../src/edge/live-sync.ts");
    const code = `import { syncLiveRoutes } from ${JSON.stringify(entry)}; syncLiveRoutes(${JSON.stringify(NAME)}, ${JSON.stringify(dir)});`;
    await Promise.all(
      [0, 1].map(
        () =>
          new Promise<void>((resolve) =>
            execFile(
              path.resolve(__dirname, "../../../node_modules/.bin/tsx"),
              ["-e", code],
              () => resolve(),
            ),
          ),
      ),
    );
    for (const host of ["p1", "p2", "first"])
      expect(
        await until(
          port,
          `${host}.empty.localhost`,
          (s) => s !== 404 && s !== 0,
          20_000,
        ),
      ).toBeLessThan(20_000);
  }, 240_000);

  it("a route changed while the edge is stopped is brought in by the timer's path once it runs", async () => {
    if (!started) return;
    let port = 0;
    const cfg = cfgFor(dir);
    spawnSync("docker", ["rm", "-f", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = runEdge(cfg);
    syncLiveRoutes(NAME, dir);
    spawnSync("docker", ["stop", "-t", "1", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    fs.writeFileSync(
      path.join(dir, "dynamic", "stack-late.yml"),
      route("late", 3),
    );
    expect(safeSyncRoutes(NAME, dir)).toBe("not-running");
    expect(pendingCopy(dir)?.code).toBe("edge_routes.not_running");
    const retry = createCopyRetry(
      () => ({ org: "x", stateDir: dir }) as never,
      async (_c, s) => void safeSyncRoutes(NAME, s),
      () => edgeIsRunning(NAME),
    );
    expect(await retry()).toBe("none");
    spawnSync("docker", ["start", NAME], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
    port = publishedPort(NAME, 80);
    const began = Date.now();
    for (let i = 0; i < 40 && (await retry()) === "none"; i++)
      await new Promise((r) => setTimeout(r, 250));
    expect(pendingCopy(dir)).toBeNull();
    expect(
      await until(
        port,
        "late.empty.localhost",
        (st) => st !== 404 && st !== 0,
        20_000,
      ),
    ).toBeLessThan(20_000);
    expect(Date.now() - began).toBeLessThan(60_000);
  }, 240_000);
});
