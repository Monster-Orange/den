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

const wsFile = () => path.join(root, "config", "local", "workspaces.yml");
const onDisk = () =>
  parseYaml(fs.readFileSync(wsFile(), "utf-8")) as {
    active: string[];
    focus?: string;
    workspaces: Record<string, unknown>;
  };

async function boot(): Promise<void> {
  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: path.join(tmp, "home"),
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
        PORT: "0",
      },
    },
  );
  server = started.server;
  base = `http://127.0.0.1:${started.port}`;
}

async function api(
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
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
const projects = async () =>
  (await api("GET", "/api/workspaces")).json as {
    active: string[];
    focus?: string;
    workspaces: Record<string, unknown>;
  };

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2729s-")));
  root = path.join(tmp, "dist");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\ngithub_org: acme\ndefaults:\n  workspace:\n    repos: [shop]\n",
  );
  fs.writeFileSync(
    wsFile(),
    "active: [default]\nfocus: default\nworkspaces:\n  default:\n    services: {}\n",
  );
  await boot();
}, 90_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("2729: deleting default through the API", () => {
  it("creating the first other project turns the empty default off", async () => {
    const r = await api("POST", "/api/workspaces/create", { name: "work" });
    expect(r.status).toBe(200);
    expect(r.json.deactivated).toBe("default");
    expect(await projects()).toMatchObject({ active: ["work"], focus: "work" });
  }, 60_000);

  it("Undo turns default back on; a later create leaves it", async () => {
    const undo = await api("POST", "/api/workspaces", {
      name: "default",
      action: "use",
    });
    expect(undo.status).toBe(200);
    expect(undo.json.deactivated).toBeUndefined();
    const r = await api("POST", "/api/workspaces/create", { name: "side" });
    expect(r.json.deactivated).toBeUndefined();
    expect((await projects()).focus).toBe("default");
  }, 60_000);

  it("refuses a CLI default that is not another project, deleting nothing", async () => {
    for (const cliDefault of ["default", "nowhere"]) {
      const r = await api("DELETE", "/api/workspaces", {
        name: "default",
        cliDefault,
      });
      expect([r.status, r.json.code]).toEqual([400, "unknown_cli_default"]);
    }
    expect(Object.keys((await projects()).workspaces)).toContain("default");
  }, 60_000);

  it("deletes default and makes the named project the CLI default", async () => {
    const r = await api("DELETE", "/api/workspaces", {
      name: "default",
      cliDefault: "side",
    });
    expect(r.status).toBe(200);
    const d = await projects();
    expect(Object.keys(d.workspaces).sort()).toEqual(["side", "work"]);
    expect(d.focus).toBe("side");
    expect(d.active).toContain("side");
  }, 60_000);

  it("after a restart default is still gone", async () => {
    await stopServer(server);
    await boot();
    expect(Object.keys((await projects()).workspaces).sort()).toEqual([
      "side",
      "work",
    ]);
  }, 90_000);

  it("the only project can be default, deleted, and nothing recreates it", async () => {
    for (const name of ["side", "work"])
      expect((await api("DELETE", "/api/workspaces", { name })).status).toBe(
        200,
      );
    fs.writeFileSync(
      wsFile(),
      "active: [default]\nfocus: default\nworkspaces:\n  default:\n    services: {}\n",
    );
    const r = await api("DELETE", "/api/workspaces", { name: "default" });
    expect(r.status).toBe(200);
    await stopServer(server);
    await boot();
    expect((await projects()).workspaces).toEqual({});
    await api("GET", "/api/services");
    expect(onDisk().workspaces).toEqual({});
  }, 90_000);
});
