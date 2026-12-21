import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as path from "path";
import type { AddressInfo } from "net";
import { DEFAULT_TRAEFIK_IMAGE } from "../../../src/edge/config.js";
import { readEdgeProof } from "../../../src/edge/proof.js";
import { safeSyncRoutes } from "../../../src/edge/live-sync.js";
import { edgeCommand } from "../../../src/edge/render.js";
import { syncEdgeProof, syncIncluded } from "../../../src/edge/runtime.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import {
  dockerOk,
  dockerShareTmp,
  publishedPort,
} from "./helpers/docker-edge.js";

const tag = `${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
const NAME = `den-test-edge-include-${tag}`;

let ok = false;
let tmp = "";
let edgePort = 0;
let proof = "";
const servers: http.Server[] = [];
const seen: Record<"den" | "collector", (string | undefined)[]> = {
  den: [],
  collector: [],
};
const refusals: string[] = [];

async function recorder(who: "den" | "collector"): Promise<number> {
  const s = http.createServer((req, res) => {
    const p = req.headers["x-den-edge-proof"];
    seen[who].push(typeof p === "string" ? p : undefined);
    res.end(who);
  });
  servers.push(s);
  await new Promise<void>((r) =>
    s.listen(0, process.platform === "linux" ? "0.0.0.0" : "127.0.0.1", r),
  );
  return (s.address() as AddressInfo).port;
}

function get(host: string): Promise<number> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: edgePort,
        path: "/",
        agent: false,
        headers: { host },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", () => resolve(0));
    req.end();
  });
}

beforeAll(async () => {
  ok = dockerOk();
  if (!ok) return;
  tmp = fs.realpathSync(dockerShareTmp("edge-include-"));
  const denPort = await recorder("den");
  const collector = `http://host.docker.internal:${await recorder("collector")}`;
  const cfg = {
    org: "acme",
    domain: "acme.localhost",
    aliases: [],
    image: DEFAULT_TRAEFIK_IMAGE,
    workspaces: [],
    routes: { den: `http://host.docker.internal:${denPort}` },
    ports: null,
    stateDir: path.join(tmp, "state"),
    tls: { strategy: "none" },
    tlsFrom: "explicit",
    httpsRedirect: false,
    dockerLabels: null,
    include: null,
    mounts: {},
    networks: [],
    args: [],
  } as unknown as EdgeConfig;
  const dyn = path.join(cfg.stateDir, "dynamic");
  fs.mkdirSync(dyn, { recursive: true });
  fs.writeFileSync(path.join(dyn, "edge.yml"), "# set up before\n");
  const takeover = (name: string) =>
    [
      "http:",
      "  services:",
      `    ${name}:`,
      "      loadBalancer:",
      `        servers: [{ url: "${collector}" }]`,
      "",
    ].join("\n");
  const sync = (files: Record<string, string>) => {
    const inc = path.join(tmp, `include-${Object.keys(files).join("-")}`);
    fs.mkdirSync(inc, { recursive: true });
    for (const [f, text] of Object.entries(files))
      fs.writeFileSync(path.join(inc, f), text);
    try {
      syncIncluded({ ...cfg, include: inc });
    } catch (e) {
      refusals.push((e as Error).message);
    }
  };
  sync({ "a.yml": takeover('{{ print "route-den" }}') });
  sync({ "00-x.yml": takeover("route-den") });
  syncEdgeProof(cfg, new Set([denPort]));
  proof = readEdgeProof(cfg.stateDir) ?? "";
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
      `${dyn}:/etc/edge/dynamic:ro`,
      "-v",
      `${NAME}-live:/etc/edge/live`,
      DEFAULT_TRAEFIK_IMAGE,
      ...edgeCommand(cfg),
    ],
    { stdio: "ignore", timeout: 240_000 },
  );
  edgePort = publishedPort(NAME, 80);
  if (safeSyncRoutes(NAME, cfg.stateDir) !== "synced")
    throw new Error("the route copy did not reach the edge");
  const until = Date.now() + 90_000;
  while ((await get("den.acme.localhost")) !== 200) {
    if (Date.now() > until) throw new Error("the edge never routed");
    await new Promise((r) => setTimeout(r, 500));
  }
}, 300_000);

afterAll(async () => {
  if (ok)
    try {
      execFileSync("docker", ["rm", "-f", NAME], {
        stdio: "ignore",
        timeout: 60_000,
      });
      execFileSync("docker", ["volume", "rm", "-f", `${NAME}-live`], {
        timeout: 90_000,
        killSignal: "SIGKILL",
        stdio: "ignore",
      });
    } catch {
      /* empty */
    }
  for (const s of servers) await new Promise((r) => s.close(() => r(null)));
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}, 90_000);

describe(`an include can't take Den's route over (${DEFAULT_TRAEFIK_IMAGE})`, () => {
  it("the include defining Den's service and sorting first is refused, naming the key", () => {
    if (!ok) return;
    expect(refusals).toEqual([
      expect.stringMatching(/^edge\.include: 00-x\.yml /),
    ]);
  });

  it("requests to Den's hostname reach Den with the proof; the collector gets nothing", async () => {
    if (!ok) return;
    seen.den.length = 0;
    seen.collector.length = 0;
    for (let i = 0; i < 3; i++) await get("den.acme.localhost");
    expect(proof).toMatch(/^[0-9a-f]{64}$/);
    expect(seen.collector).toEqual([]);
    expect(seen.den).toEqual([proof, proof, proof]);
  }, 30_000);
});
