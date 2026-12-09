import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import type { AddressInfo } from "net";
import { DEFAULT_TRAEFIK_IMAGE } from "../../../src/edge/config.js";
import { edgeCommand, renderEdgeDynamic } from "../../../src/edge/render.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import { dockerOk, dockerShareTmp, freePort } from "./helpers/docker-edge.js";

const NAME = `den-test-edge-empty-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;

let started = false;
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
    try {
      execFileSync("docker", ["rm", "-f", NAME], {
        stdio: "ignore",
        timeout: 60_000,
      });
    } catch {
      /* empty */
    }
  await new Promise<void>((r) => upstream.close(() => r()));
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

describe("an edge with no routes of its own", () => {
  it("still serves the other route files beside its own", async () => {
    if (!dockerOk()) return;
    await new Promise<void>((r) => upstream.listen(0, "0.0.0.0", r));
    const up = (upstream.address() as AddressInfo).port;
    const edgePort = await freePort();
    dir = dockerShareTmp("edge-empty-");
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
    fs.writeFileSync(path.join(dir, "000-den.yml"), renderEdgeDynamic(cfg));
    fs.writeFileSync(
      path.join(dir, "stack-app.yml"),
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
    started = true;
    execFileSync(
      "docker",
      [
        "run",
        "-d",
        "--name",
        NAME,
        "-p",
        `127.0.0.1:${edgePort}:80`,
        "--add-host",
        "host.docker.internal:host-gateway",
        "-v",
        `${dir}:/etc/edge/dynamic:ro`,
        DEFAULT_TRAEFIK_IMAGE,
        ...edgeCommand(cfg),
      ],
      { stdio: "ignore", timeout: 180_000 },
    );
    const until = Date.now() + 60_000;
    let got = await status(edgePort);
    while (got !== 200 && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 300));
      got = await status(edgePort);
    }
    expect(got).toBe(200);
  }, 240_000);
});
