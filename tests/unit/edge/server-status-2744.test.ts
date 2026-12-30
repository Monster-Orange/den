import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { saveLease } from "../../../src/edge/server-lease.js";
import { sharedEdgeLines } from "../../../src/edge/server-status.js";
import { getDistRoot, getProfile } from "../../../src/shared/paths.js";
import { envName } from "../../../src/shared/profile.js";

const homeKey = envName(getProfile(), "HOME");
const saved = {
  home: process.env[homeKey],
  socket: process.env.DEN_EDGE_SOCKET,
};
delete process.env.DEN_ROOT;

let dir = "";
let server: http.Server;
let api = 1;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sst-"));
  process.env[homeKey] = path.join(dir, "home");
  process.env.DEN_EDGE_SOCKET = path.join(dir, "a.sock");
  api = 1;
  server = http.createServer((req, res) => {
    const body =
      req.url === "/v1/status"
        ? {
            api,
            version: "1.0.0",
            container: "den-edge",
            docker: true,
            https: true,
            publish: false,
            domains: [{ name: "acme.localhost", aliases: [], tls: "mkcert" }],
          }
        : req.url === "/v1/routes"
          ? {
              routes: [
                {
                  host: "app.webapp.acme.localhost",
                  to: {
                    container: "webapp-main-frontend-1",
                    port: 3000,
                    network: "n",
                  },
                  owner: "den1",
                  set: "webapp-main",
                  state: "pending",
                },
              ],
            }
          : { claims: [{ host: "app.webapp.acme.localhost", owner: "den1" }] };
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((done) =>
    server.listen(process.env.DEN_EDGE_SOCKET, done),
  );
});

afterEach(async () => {
  await new Promise((done) => server.close(done));
  if (saved.home === undefined) delete process.env[homeKey];
  else process.env[homeKey] = saved.home;
  process.env.DEN_EDGE_SOCKET = saved.socket;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("edge status through the shared edge's API (#2744)", () => {
  it("is null without a lease, so the own edge answers", async () => {
    expect(await sharedEdgeLines()).toBeNull();
  });

  it("is null when what answers does not speak API 1", async () => {
    saveLease({
      root: getDistRoot(),
      port: 7801,
      urls: [],
      container: "den-edge",
    });
    api = 2;
    expect(await sharedEdgeLines()).toBeNull();
  });

  it("lists each route with its target, owner and state", async () => {
    saveLease({
      root: getDistRoot(),
      port: 7801,
      urls: [],
      container: "den-edge",
    });
    const text = (await sharedEdgeLines())!.join("\n");
    expect(text).toContain("app.webapp.acme.localhost");
    expect(text).toContain("webapp-main-frontend-1:3000");
    expect(text).toContain("[den1] pending");
    expect(text).toContain("acme.localhost");
  });
});
