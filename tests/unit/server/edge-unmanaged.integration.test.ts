import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { startDenServer, stopServer } from "../../child-servers.js";
import { EDGE_PROOF, writeTestEdgeProof } from "./helpers/edge-proof.js";

const ENGINE = path.resolve(__dirname, "../../..");
const TSX = path.join(ENGINE, "node_modules", ".bin", "tsx");
let tmp = "";
let edgeDir = "";
let dockerLog = "";
let port = 0;
let server: ChildProcess;
let before: Record<string, string> = {};

function get(
  p: string,
  headers: Record<string, string>,
): Promise<{ status: number; location: string; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "localhost",
        port,
        path: p,
        method: "GET",
        agent: false,
        timeout: 15_000,
        setHost: false,
        headers,
      },
      (res) => {
        let out = "";
        res.on("data", (d: Buffer) => (out += d.toString()));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            location: String(res.headers.location ?? ""),
            body: out,
          }),
        );
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`timeout: ${p}`)));
    req.end();
  });
}

function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fs.readdirSync(dir).sort())
    out[f] = fs.readFileSync(path.join(dir, f), "utf-8");
  return out;
}

async function edgeSettled(): Promise<void> {
  const local = { host: `localhost:${port}` };
  for (let i = 0; i < 200; i++) {
    const r = await get("/api/server-info", local);
    if (r.status === 200 && JSON.parse(r.body).edgeSettled === true) return;
    await new Promise((res) => setTimeout(res, 100));
  }
  throw new Error("the edge step never settled");
}

beforeAll(async () => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-unmanaged-")),
  );
  const root = path.join(tmp, "dist");
  edgeDir = path.join(tmp, "other-dens-edge");
  dockerLog = path.join(tmp, "docker.log");
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(
    path.join(bin, "docker"),
    [
      "#!/bin/sh",
      `echo "$*" >> "${dockerLog}"`,
      'case "$1" in',
      "  ps) exit 0 ;;",
      '  inspect|network) echo "Error: No such object" >&2; exit 1 ;;',
      "  *) exit 0 ;;",
      "esac",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "edge:",
      "  org: acme",
      "  domain: acme.test",
      "  managed: false",
      `  state_dir: ${edgeDir}`,
      "  tls: none",
      "",
    ].join("\n"),
  );
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "config", "local", "user.yml"),
    "web:\n  url: https://den.acme.test\n  address_check_cache_seconds: 3600\n",
  );
  writeTestEdgeProof(edgeDir);
  fs.writeFileSync(
    path.join(edgeDir, "000-den.yml"),
    "# the other Den's routes\n",
  );
  before = snapshot(edgeDir);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    DEN_ROOT: root,
    DEN_ENGINE_ROOT: ENGINE,
    DEN_HOME: path.join(tmp, "home", ".den"),
    HOME: path.join(tmp, "home"),
    DEN_NO_OPEN: "1",
    NO_COLOR: "1",
  };
  delete env.DEN_EDGE_DIR;
  const started = await startDenServer(
    TSX,
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    { cwd: root, env },
    { timeoutMs: 30_000 },
  );
  server = started.server;
  port = started.port;
  await edgeSettled();
}, 60_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("edge.managed: false (another Den runs the machine's edge)", () => {
  it("never starts, stops or rewrites the edge: no docker call changes a container, and the edge's folder is untouched", () => {
    const calls = fs.existsSync(dockerLog)
      ? fs.readFileSync(dockerLog, "utf-8").split("\n").filter(Boolean)
      : [];
    const changing = calls.filter(
      (c) => !/^(ps|inspect|network inspect|events|version|info)\b/.test(c),
    );
    expect(changing).toEqual([]);
    expect(snapshot(edgeDir)).toEqual(before);
  });

  it("answers to its edge hostname, as from another machine: a sign-in, not a 421, even with the other Den's proof", async () => {
    for (const host of ["den.acme.test", "den.acme.test:443"]) {
      const away = await get("/api/server-info", {
        host,
        "x-forwarded-for": "203.0.113.7",
      });
      const claimed = await get("/api/server-info", {
        host,
        "x-forwarded-for": "127.0.0.1",
        ...EDGE_PROOF,
      });
      expect([away.status, JSON.parse(away.body).code]).toEqual([
        401,
        "signin_required",
      ]);
      expect([claimed.status, JSON.parse(claimed.body).code]).toEqual([
        401,
        "signin_required",
      ]);
    }
  });

  it("issue 2022 point 2: /signin on its own address never redirects to itself", async () => {
    const through = (host: string, proto: string) =>
      get("/signin", {
        host,
        "x-forwarded-proto": proto,
        "x-forwarded-for": "203.0.113.7",
        accept: "text/html",
      });
    const first = await through("den.acme.test", "https");
    expect([first.status, first.location]).toEqual([401, ""]);
    const plain = await through("den.acme.test", "http");
    expect([plain.status, plain.location]).toEqual([
      303,
      "https://den.acme.test/signin",
    ]);
    for (const host of ["den.acme.test", "den.acme.test:443"]) {
      const there = await through(host, "https");
      expect([there.status, there.location]).toEqual([401, ""]);
    }
  });

  it("still refuses a host name that isn't its own", async () => {
    const r = await get("/api/server-info", { host: "evil.example" });
    expect(r.status).toBe(421);
  });
});
