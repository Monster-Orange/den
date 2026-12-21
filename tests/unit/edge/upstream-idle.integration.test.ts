import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as path from "path";
import type { AddressInfo } from "net";
import { DEFAULT_TRAEFIK_IMAGE } from "../../../src/edge/config.js";
import { edgeCommand, renderEdgeDynamic } from "../../../src/edge/render.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import {
  dockerOk,
  dockerShareTmp,
  publishedPort,
  onHostFolder,
} from "./helpers/docker-edge.js";

const IDLE_CLOSE_MS = 1500;
const NAME = `den-test-edge-idle-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;

let ok = false;
const upstreams: net.Server[] = [];
let dir = "";
let edgePort = 0;
const seen: string[] = [];

function wholeRequest(buf: Buffer): number {
  const end = buf.indexOf("\r\n\r\n");
  if (end < 0) return 0;
  const head = buf.subarray(0, end).toString("latin1");
  const len = Number(/\r\ncontent-length:\s*(\d+)/i.exec(head)?.[1] ?? 0);
  return buf.length >= end + 4 + len ? end + 4 + len : 0;
}

function startUpstream(): Promise<number> {
  const upstream = net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    let lastAnswer = 0;
    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (let n = wholeRequest(buf); n; n = wholeRequest(buf)) {
        buf = buf.subarray(n);
        if (lastAnswer && Date.now() - lastAnswer >= IDLE_CLOSE_MS) {
          seen.push("dropped");
          sock.destroy();
          return;
        }
        seen.push("answered");
        sock.write(
          "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: keep-alive\r\n\r\nok",
        );
        lastAnswer = Date.now();
      }
    });
    sock.on("error", () => undefined);
  });
  upstreams.push(upstream);
  return new Promise((r) =>
    upstream.listen(0, "0.0.0.0", () =>
      r((upstream.address() as AddressInfo).port),
    ),
  );
}

const post = (
  host = "app.idle.localhost",
): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    const body = JSON.stringify({ ping: 1 });
    const req = http.request(
      {
        host: "127.0.0.1",
        port: edgePort,
        path: "/mcp",
        method: "POST",
        agent: false,
        headers: {
          host,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let t = "";
        res.on("data", (d: Buffer) => (t += d.toString()));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: t }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });

beforeAll(async () => {
  ok = dockerOk();
  if (!ok) return;
  const up = await startUpstream();
  dir = dockerShareTmp("edge-idle-");
  const cfg: EdgeConfig = {
    org: "idle",
    domain: "idle.localhost",
    aliases: [],
    image: DEFAULT_TRAEFIK_IMAGE,
    workspaces: [],
    routes: { app: `http://host.docker.internal:${up}` },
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
  fs.writeFileSync(path.join(dir, "edge.yml"), renderEdgeDynamic(cfg));
  const up2 = await startUpstream();
  fs.writeFileSync(
    path.join(dir, "labels.yml"),
    [
      "http:",
      "  routers:",
      "    from-labels:",
      "      entryPoints: [web]",
      "      rule: Host(`labels.idle.localhost`)",
      "      service: from-labels",
      "  services:",
      "    from-labels:",
      "      loadBalancer:",
      "        servers:",
      `          - url: http://host.docker.internal:${up2}`,
      "",
    ].join("\n"),
  );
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
      `${dir}:/etc/edge/dynamic:ro`,
      DEFAULT_TRAEFIK_IMAGE,
      ...onHostFolder(edgeCommand(cfg)),
    ],
    { stdio: "ignore", timeout: 180_000 },
  );
  edgePort = publishedPort(NAME, 80);
  const until = Date.now() + 60_000;
  for (;;) {
    const r = await post().catch(() => null);
    if (r?.status === 200) break;
    if (Date.now() > until) throw new Error("the test edge never routed");
    await new Promise((r) => setTimeout(r, 300));
  }
}, 240_000);

afterAll(async () => {
  if (ok)
    try {
      execFileSync("docker", ["rm", "-f", NAME], {
        stdio: "ignore",
        timeout: 60_000,
      });
    } catch {
      /* empty */
    }
  for (const u of upstreams) await new Promise<void>((r) => u.close(() => r()));
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}, 90_000);

describe("#67: a POST through the edge after idle", () => {
  it("not a 502 on a route Den didn't write either (Docker labels): the edge's idle limit is every route's", async () => {
    if (!ok) return;
    const until = Date.now() + 30_000;
    while (
      (await post("labels.idle.localhost").catch(() => null))?.status !== 200
    )
      if (Date.now() > until) throw new Error("the labels route never routed");
      else await new Promise((r) => setTimeout(r, 300));
    seen.length = 0;
    expect((await post("labels.idle.localhost")).status).toBe(200);
    await new Promise((r) => setTimeout(r, 3000));
    const r = await post("labels.idle.localhost");
    expect([r.status, seen]).toEqual([200, ["answered", "answered"]]);
  }, 60_000);

  it("is not a 502: the edge drops an idle upstream connection before the upstream does", async () => {
    if (!ok) return;
    seen.length = 0;
    expect((await post()).status).toBe(200);
    await new Promise((r) => setTimeout(r, 3000));
    const r = await post();
    expect([r.status, seen]).toEqual([200, ["answered", "answered"]]);
  }, 60_000);
});
