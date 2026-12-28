import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parse as parseYaml } from "yaml";
import { denAuth } from "./helpers/den-auth.js";
import { startDenServer, stopServer } from "../../child-servers.js";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp = "";
let root = "";
let base = "";
let server: ChildProcess;

const projects = () =>
  Object.keys(
    (
      parseYaml(
        fs.readFileSync(
          path.join(root, "config", "local", "workspaces.yml"),
          "utf-8",
        ),
      ) as { workspaces: object }
    ).workspaces,
  );
const stackState = () => path.join(tmp, "edge", "stacks", "web-side");

async function api(method: string, url: string, body?: unknown) {
  const r = await fetch(base + url, {
    method,
    headers: {
      ...denAuth(path.join(tmp, "home")),
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, json: (await r.json()) as never };
}

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-3127d-")));
  root = path.join(tmp, "dist");
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(tmp, "shop"));
  fs.writeFileSync(
    path.join(bin, "docker"),
    `#!/bin/sh\ntest -f ${path.join(tmp, "docker-ok")}\n`,
    { mode: 0o755 },
  );
  fs.writeFileSync(path.join(bin, "launchctl"), "#!/bin/sh\nexit 1\n", {
    mode: 0o755,
  });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\ngithub_org: acme\nedge:\n  org: acme\n  domain: acme.test\nstacks:\n  web:\n    repo: shop\n",
  );
  fs.writeFileSync(
    path.join(root, "config", "local", "workspaces.yml"),
    "active: [work]\nfocus: work\nworkspaces:\n  work:\n    services: {}\n  side:\n    services: {}\n",
  );
  fs.mkdirSync(stackState(), { recursive: true });
  fs.mkdirSync(path.join(tmp, "edge", "stacks", "web-work"), {
    recursive: true,
  });
  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        PATH: [bin, path.dirname(process.execPath), "/usr/bin", "/bin"].join(
          path.delimiter,
        ),
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: path.join(tmp, "home"),
        DEN_EDGE_DIR: path.join(tmp, "edge"),
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
        PORT: "0",
      },
    },
  );
  server = started.server;
  base = `http://127.0.0.1:${started.port}`;
}, 90_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("deleting a project stops its stacks first (#3127)", () => {
  it("says how many stacks the project has", async () => {
    const r = await api("GET", "/api/workspaces/cleanup-preview?name=side");
    expect((r.json as { stacks: number }).stacks).toBe(1);
  }, 60_000);

  it("keeps the project when a stack can't be stopped", async () => {
    const r = await api("DELETE", "/api/workspaces", { name: "side" });
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({
      ok: false,
      code: "stacks_running",
      stacks: ["web"],
      dockerAnswered: false,
    });
    expect(projects()).toContain("side");
  }, 180_000);

  it("stops a running stack with the real command, then deletes", async () => {
    fs.writeFileSync(path.join(tmp, "docker-ok"), "");
    const r = await api("DELETE", "/api/workspaces", {
      name: "work",
      stacksOnly: true,
    });
    fs.rmSync(path.join(tmp, "docker-ok"));
    expect(r.status).toBe(200);
    expect(
      fs.existsSync(path.join(tmp, "edge", "stacks", "web-work", "down")),
    ).toBe(true);
  }, 180_000);

  it("deletes with docker off once the stack is down", async () => {
    fs.writeFileSync(path.join(stackState(), "down"), "");
    const r = await api("DELETE", "/api/workspaces", { name: "side" });
    expect(r.status).toBe(200);
    expect(projects()).not.toContain("side");
  }, 180_000);
});
