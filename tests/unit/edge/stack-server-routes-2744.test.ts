import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import {
  sharedEdgeSilent,
  stackServer,
} from "../../../src/edge/server-routes.js";
import { saveLease, saveToken } from "../../../src/edge/server-lease.js";
import { writeStackRoutes } from "../../../src/projects/stacks/route-write.js";
import { thisDen } from "../../../src/projects/stacks/claims.js";
import { getDistRoot, getProfile } from "../../../src/shared/paths.js";
import { envName } from "../../../src/shared/profile.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import type {
  ResolvedProject,
  StackConfig,
} from "../../../src/projects/stacks/types.js";

interface Seen {
  method: string;
  url: string;
  auth: string | undefined;
  body: { routes?: { host: string }[] };
}

const TOKEN = "c".repeat(64);
const homeKey = envName(getProfile(), "HOME");
const saved = {
  home: process.env[homeKey],
  socket: process.env.DEN_EDGE_SOCKET,
};
delete process.env.DEN_ROOT;

let dir = "";
let server: http.Server;
let seen: Seen[] = [];
let answer: { status: number; body: object } = {
  status: 200,
  body: { urls: [] },
};

const edge = {
  org: "acme",
  domain: "acme.localhost",
  aliases: [],
  stateDir: "",
} as unknown as EdgeConfig;
const stack: StackConfig = {
  name: "webapp",
  repo: "webapp",
  repoPath: "/repo",
  files: [],
  routes: { app: "frontend:3000" },
  generate: [],
  uses: [],
  env: {},
  profiles: [],
};
const resolved: ResolvedProject = {
  name: "webapp-main",
  services: { frontend: {} },
};

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ssr-"));
  edge.stateDir = path.join(dir, "edge");
  fs.mkdirSync(path.join(edge.stateDir, "dynamic"), { recursive: true });
  process.env[homeKey] = path.join(dir, "home");
  process.env.DEN_EDGE_SOCKET = path.join(dir, "a.sock");
  seen = [];
  answer = { status: 200, body: { urls: [] } };
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString();
      seen.push({
        method: req.method!,
        url: req.url!,
        auth: req.headers.authorization,
        body: text ? JSON.parse(text) : {},
      });
      if (req.url === "/v1/status") {
        res.end(JSON.stringify({ api: 1, container: "den-edge" }));
        return;
      }
      res.writeHead(answer.status, { "content-type": "application/json" });
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((done) =>
    server.listen(process.env.DEN_EDGE_SOCKET, done),
  );
  saveToken(TOKEN);
  saveLease({
    root: getDistRoot(),
    port: 7801,
    urls: [],
    container: "den-edge",
  });
});

afterEach(async () => {
  await new Promise((done) => server.close(done));
  if (saved.home === undefined) delete process.env[homeKey];
  else process.env[homeKey] = saved.home;
  process.env.DEN_EDGE_SOCKET = saved.socket;
  fs.rmSync(dir, { recursive: true, force: true });
});

const ctx = (via: NonNullable<Awaited<ReturnType<typeof stackServer>>>) => ({
  edge,
  workspace: "main",
  server: via,
});

describe("stacks through the edge server (#2744)", () => {
  it("is not there without a lease", async () => {
    fs.rmSync(path.join(dir, "home"), { recursive: true, force: true });
    expect(await stackServer()).toBeNull();
  });

  it("collects a stack's routes and writes no route file", async () => {
    const via = (await stackServer())!;
    writeStackRoutes(ctx(via), stack, resolved);
    expect(fs.readdirSync(path.join(edge.stateDir, "dynamic"))).toEqual([]);
    expect(seen.filter((s) => s.method !== "GET")).toEqual([]);
    await via.flush();
    const put = seen.find((s) => s.method === "PUT")!;
    expect(put.url).toBe(`/v1/routes/${thisDen().id}/webapp-main`);
    expect(put.auth).toBe(`Bearer ${TOKEN}`);
    expect(put.body.routes!.map((r) => r.host)).toEqual([
      "app.webapp.acme.localhost",
    ]);
  });

  it("removes the set when the stack has no routes", async () => {
    const via = (await stackServer())!;
    writeStackRoutes(ctx(via), { ...stack, routes: {} }, resolved);
    await via.flush();
    expect(seen.find((s) => s.method === "DELETE")!.url).toBe(
      `/v1/routes/${thisDen().id}/webapp-main`,
    );
  });

  it("knows the shared edge's container, for the network joins with aliases", async () => {
    expect((await stackServer())!.container).toBe("den-edge");
  });

  it("removes a stack's routes at once when asked, before anything else is stopped", async () => {
    const via = (await stackServer())!;
    expect(await via.remove("webapp-main")).toEqual([]);
    expect(seen.map((s) => s.method).filter((m) => m !== "GET")).toEqual([
      "DELETE",
    ]);
    expect(via.pending.size).toBe(0);
  });

  it("a refused removal comes back as a problem and does not throw, so the stack can still be stopped", async () => {
    const via = (await stackServer())!;
    answer = { status: 409, body: { error: { code: "token_mismatch" } } };
    expect(await via.remove("webapp-main")).toEqual(["token_mismatch"]);
  });

  it("knows a lease is held while the shared edge does not answer", async () => {
    expect(await stackServer()).not.toBeNull();
    await new Promise((done) => server.close(done));
    expect(await stackServer()).toBeNull();
    expect(sharedEdgeSilent()).toBe(true);
    fs.rmSync(path.join(dir, "home"), { recursive: true, force: true });
    expect(sharedEdgeSilent()).toBe(false);
  });

  it("says who holds each route, and passes on the server's refusal of another owner's", async () => {
    const via = (await stackServer())!;
    const held = {
      host: "app.webapp.acme.localhost",
      owner: "other",
      set: "s",
    };
    answer = { status: 200, body: { routes: [held] } };
    expect(await via.holders()).toEqual([held]);
    writeStackRoutes(ctx(via), stack, resolved);
    answer = {
      status: 409,
      body: { error: { code: "name_taken", host: held.host, owner: "other" } },
    };
    await expect(via.flush()).rejects.toMatchObject({
      code: "name_taken",
      owner: "other",
    });
  });

  it("reports docker_down as a problem and throws any other refusal", async () => {
    const via = (await stackServer())!;
    writeStackRoutes(ctx(via), stack, resolved);
    answer = { status: 503, body: { error: { code: "docker_down" } } };
    expect(await via.flush()).toEqual(["docker_down"]);
    writeStackRoutes(ctx(via), stack, resolved);
    answer = {
      status: 409,
      body: { error: { code: "name_taken", host: "x" } },
    };
    await expect(via.flush()).rejects.toMatchObject({ code: "name_taken" });
  });
});
