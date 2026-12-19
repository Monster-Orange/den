import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import * as tls from "tls";
import type { AddressInfo } from "net";
import { DEFAULT_TRAEFIK_IMAGE } from "../../../src/edge/config.js";
import { safeSyncRoutes } from "../../../src/edge/live-sync.js";
import {
  EDGE_ROOT_LABEL,
  edgeCommand,
  renderEdgeDynamic,
} from "../../../src/edge/render.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import { stackCertificate } from "../../../src/projects/stacks/stack-cert.js";
import {
  dockerOk,
  dockerShareTmp,
  publishedPort,
} from "./helpers/docker-edge.js";

const tag = crypto.randomBytes(3).toString("hex");
const NAME = `den-test-edge-shared-${process.pid}-${tag}`;
const VOL = `${NAME}-live`;
let dir = "";
let started = false;
const PATH_BEFORE = process.env.PATH;
const FAKE_MKCERT = [
  "#!/bin/sh",
  '[ -n "$CAROOT" ] || { echo "the fake mkcert needs CAROOT" >&2; exit 1; }',
  "cert=; key=; names=",
  'while [ $# -gt 0 ]; do case "$1" in -cert-file) cert=$2; shift 2;; -key-file) key=$2; shift 2;; *) names="$names $1"; shift;; esac; done',
  'mkdir -p "$CAROOT"',
  'if [ ! -f "$CAROOT/rootCA.pem" ]; then openssl req -x509 -newkey rsa:2048 -nodes -keyout "$CAROOT/rootCA-key.pem" -out "$CAROOT/rootCA.pem" -subj "/CN=den test throwaway CA" -days 2 >/dev/null 2>&1 || exit 1; fi',
  'san=; for n in $names; do san="$san,DNS:$n"; done; san=${san#,}',
  'openssl req -newkey rsa:2048 -nodes -keyout "$key" -out "$key.csr" -subj "/CN=throwaway" >/dev/null 2>&1 || exit 1',
  'printf "subjectAltName=%s\\n" "$san" > "$key.ext"',
  'openssl x509 -req -in "$key.csr" -CA "$CAROOT/rootCA.pem" -CAkey "$CAROOT/rootCA-key.pem" -CAcreateserial -out "$cert" -days 2 -extfile "$key.ext" >/dev/null 2>&1 || exit 1',
  'rm -f "$key.csr" "$key.ext"',
  "",
].join("\n");
const haveOpenssl =
  spawnSync("openssl", ["version"], { timeout: 90_000, killSignal: "SIGKILL" })
    .status === 0;
const can = dockerOk() && haveOpenssl;
if (!can)
  console.warn(
    `edge-shared-den-2408 skipped: ${dockerOk() ? "openssl is missing" : "Docker is not available"}`,
  );
const maybe = can ? it : it.skip;
const upstream = http.createServer((_req, res) => res.end("ok"));

afterAll(async () => {
  process.env.PATH = PATH_BEFORE;
  if (started) {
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
  }
  await new Promise<void>((r) => upstream.close(() => r()));
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}, 90_000);

const base = (stateDir: string, ca: string) =>
  ({
    org: `shared${tag}`,
    domain: "shared.localhost",
    aliases: [],
    image: DEFAULT_TRAEFIK_IMAGE,
    workspaces: [],
    routes: {},
    ports: null,
    stateDir,
    tls: { strategy: "mkcert", ca },
    tlsFrom: "explicit",
    httpsRedirect: false,
    dockerLabels: null,
    include: null,
    mounts: {},
    networks: [],
    args: [],
  }) as unknown as EdgeConfig;

function altNames(port: number, host: string): Promise<string> {
  return new Promise((resolve) => {
    const s = tls.connect(
      { host: "127.0.0.1", port, servername: host, rejectUnauthorized: false },
      () => {
        const alt = s.getPeerCertificate().subjectaltname ?? "";
        s.destroy();
        resolve(alt);
      },
    );
    s.on("error", () => resolve(""));
  });
}

describe("two Dens share one edge: the second Den's new stack is served over https with its own certificate (issue 2408)", () => {
  maybe(
    "its route file and certificate reach the edge with no restart",
    async () => {
      await new Promise<void>((r) => upstream.listen(0, "0.0.0.0", r));
      const up = (upstream.address() as AddressInfo).port;
      let httpsPort = 0;
      dir = dockerShareTmp("edge-shared-");
      const ca = path.join(dir, "throwaway-ca");
      fs.mkdirSync(ca);
      fs.mkdirSync(path.join(dir, "dynamic"));
      fs.mkdirSync(path.join(dir, "certs"));
      const shim = path.join(dir, "shim");
      fs.mkdirSync(shim);
      fs.writeFileSync(path.join(shim, "mkcert"), FAKE_MKCERT, { mode: 0o755 });
      process.env.PATH = `${shim}${path.delimiter}${PATH_BEFORE}`;
      execFileSync(
        path.join(shim, "mkcert"),
        [
          "-cert-file",
          path.join(dir, "seed.pem"),
          "-key-file",
          path.join(dir, "seed-key.pem"),
          "seed.shared.localhost",
        ],
        {
          timeout: 90_000,
          killSignal: "SIGKILL",
          env: { ...process.env, CAROOT: ca },
          stdio: "ignore",
        },
      );
      const owner = base(dir, ca);
      fs.writeFileSync(
        path.join(dir, "dynamic", "000-den.yml"),
        renderEdgeDynamic(owner),
      );
      execFileSync("docker", ["volume", "create", VOL], {
        timeout: 90_000,
        killSignal: "SIGKILL",
        stdio: "ignore",
      });
      started = true;
      execFileSync(
        "docker",
        [
          "run",
          "-d",
          "--name",
          NAME,
          "--label",
          `${EDGE_ROOT_LABEL}=${dir}`,
          "-p",
          `127.0.0.1::443`,
          "--add-host",
          "host.docker.internal:host-gateway",
          "-v",
          `${path.join(dir, "dynamic")}:/etc/edge/dynamic:ro`,
          "-v",
          `${path.join(dir, "certs")}:/etc/edge/certs:ro`,
          "-v",
          `${VOL}:/etc/edge/live`,
          DEFAULT_TRAEFIK_IMAGE,
          ...edgeCommand(owner),
        ],
        { stdio: "ignore", timeout: 180_000 },
      );
      httpsPort = publishedPort(NAME, 443);
      expect(safeSyncRoutes(NAME, dir)).toBe("synced");

      const sharing = { ...base(dir, ca), managed: false } as EdgeConfig;
      const cert = stackCertificate(sharing, "shop", "shop-main");
      expect(cert).not.toBeNull();
      fs.writeFileSync(
        path.join(dir, "dynamic", "stack-shop-main.yml"),
        [
          "http:",
          "  routers:",
          "    shop:",
          "      entryPoints: [websecure]",
          "      rule: Host(`app.shop.shared.localhost`)",
          "      service: shop",
          "      tls: {}",
          "  services:",
          "    shop:",
          "      loadBalancer:",
          "        servers:",
          `          - url: http://host.docker.internal:${up}`,
          "tls:",
          "  certificates:",
          `    - certFile: ${cert?.certFile}`,
          `      keyFile: ${cert?.keyFile}`,
          "",
        ].join("\n"),
      );
      expect(safeSyncRoutes(NAME, dir, { requireLabel: true })).toBe("synced");
      const t0 = Date.now();
      let alt = "";
      while (
        !alt.includes("*.shop.shared.localhost") &&
        Date.now() - t0 < 30_000
      ) {
        alt = await altNames(httpsPort, "app.shop.shared.localhost");
        if (!alt.includes("*.shop.shared.localhost"))
          await new Promise((r) => setTimeout(r, 200));
      }
      console.warn(
        `2408 shared-edge certificate served after ${Date.now() - t0} ms: ${alt}`,
      );
      expect(alt).toContain("*.shop.shared.localhost");
    },
    240_000,
  );
});
