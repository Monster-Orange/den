import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import type { AddressInfo } from "net";
import { DEFAULT_TRAEFIK_IMAGE } from "../../../src/edge/config.js";
import { safeSyncRoutes } from "../../../src/edge/live-sync.js";
import { beginWatch, settleWatches } from "../../../src/edge/provider-check.js";
import { setAsideRejectedRoutes } from "../../../src/edge/rejected-routes.js";
import { edgeCommand, renderEdgeDynamic } from "../../../src/edge/render.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import {
  dockerOk,
  dockerShareTmp,
  publishedPort,
} from "./helpers/docker-edge.js";

const NAME = `den-test-edge-aside-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;

const VOL = `${NAME}-live`;
let started = false;
let livePort = 0;
let dir = "";
const upstream = http.createServer((_req, res) => res.end("ok"));

const status = (port: number): Promise<number> =>
  new Promise((resolve) => {
    http
      .get(
        {
          host: "127.0.0.1",
          port,
          agent: false,
          headers: { host: "app.empty.localhost" },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      )
      .on("error", () => resolve(0));
  });

afterAll(async () => {
  if (started)
    spawnSync("docker", ["rm", "-f", NAME], {
      stdio: "ignore",
      timeout: 60_000,
    });
  if (started)
    spawnSync("docker", ["volume", "rm", "-f", VOL], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      stdio: "ignore",
    });
  await new Promise<void>((r) => upstream.close(() => r()));
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}, 90_000);

describe("an edge started with one bad route file present (issue 2408)", () => {
  it("sets it aside and still serves the other stacks' routes", async () => {
    if (!dockerOk()) return;
    await new Promise<void>((r) => upstream.listen(0, "0.0.0.0", r));
    const up = (upstream.address() as AddressInfo).port;
    let edgePort = 0;
    dir = dockerShareTmp("edge-aside-");
    const cfg: EdgeConfig = {
      org: "empty",
      domain: "empty.localhost",
      aliases: [],
      image: DEFAULT_TRAEFIK_IMAGE,
      workspaces: [],
      routes: {},
      ports: null,
      stateDir: dir,
      tls: { strategy: "none" },
      tlsFrom: "explicit",
      httpsRedirect: false,
      dockerLabels: null,
      include: null,
      mounts: {},
      networks: [],
      args: [],
    };
    fs.mkdirSync(path.join(dir, "dynamic"));
    fs.writeFileSync(
      path.join(dir, "dynamic", "000-den.yml"),
      renderEdgeDynamic(cfg),
    );
    fs.writeFileSync(
      path.join(dir, "dynamic", "stack-app.yml"),
      [
        "http:",
        "  routers:",
        "    app:",
        "      entryPoints: [web]",
        "      rule: Host(`app.empty.localhost`)",
        "      service: app",
        "  services:",
        "    app:",
        "      loadBalancer:",
        "        servers:",
        `          - url: http://host.docker.internal:${up}`,
        "",
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(dir, "dynamic", "stack-bad.yml"),
      "http:\n  routers: {}\n  services: {}\n",
    );
    expect(setAsideRejectedRoutes(dir).map((x) => x.file)).toEqual([
      "stack-bad.yml",
    ]);
    started = true;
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
        "-v",
        `${VOL}:/etc/edge/live`,
        DEFAULT_TRAEFIK_IMAGE,
        ...edgeCommand(cfg),
      ],
      { stdio: "ignore", timeout: 180_000 },
    );
    edgePort = publishedPort(NAME, 80);
    expect(safeSyncRoutes(NAME, dir)).toBe("synced");
    const until = Date.now() + 60_000;
    let got = await status(edgePort);
    while (got !== 200 && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 300));
      got = await status(edgePort);
    }
    expect(got).toBe(200);
    livePort = edgePort;
  }, 240_000);

  it("moves a file only Traefik refuses to rejected/ with its code, and the other stack answers again", async () => {
    if (!livePort) return;
    const badName = "stack-bad2.yml";
    const refused = [
      "http:",
      "  routers:",
      "    bad:",
      "      entryPoints: [web]",
      "      rule: Host(`bad.empty.localhost`)",
      "      service: bad",
      "      noSuchField: 1",
      "  services:",
      "    bad:",
      "      loadBalancer:",
      "        servers:",
      "          - url: http://127.0.0.1:9",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(dir, "dynamic", badName), refused);
    const watch = beginWatch({
      stateDir: dir,
      container: NAME,
      file: badName,
    });
    expect(safeSyncRoutes(NAME, dir)).toBe("synced");
    const errors = settleWatches([watch], { windowMs: 8000 });
    expect(errors.map((e) => e.code)).toEqual(["stack_routes.traefik_error"]);
    expect(fs.existsSync(path.join(dir, "rejected", badName))).toBe(true);
    expect(fs.existsSync(path.join(dir, "dynamic", badName))).toBe(false);
    const until = Date.now() + 60_000;
    let got = await status(livePort);
    while (got !== 200 && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 300));
      got = await status(livePort);
    }
    expect(got).toBe(200);
  }, 240_000);
});
