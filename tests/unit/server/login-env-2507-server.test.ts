import { afterAll, beforeAll, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnServer, stopServer } from "../../child-servers.js";
import { listLive } from "../../live-listing.js";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp: string;
let server: ChildProcess | undefined;

const statusFile = (): string | undefined =>
  listLive(tmp).find((f) => path.basename(f) === "login-env.json");

beforeAll(() => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-2507-srv-")),
  );
  const dist = path.join(tmp, "dist");
  fs.mkdirSync(path.join(dist, "config", "local"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "home"));
  fs.writeFileSync(path.join(dist, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(dist, "config", "den.yml"),
    "web:\n  port: 18888\n",
  );
  server = spawnServer(
    process.execPath,
    [
      path.join(ENGINE, "node_modules", ".bin", "tsx"),
      path.join(ENGINE, "src", "ui", "server", "index.ts"),
    ],
    {
      cwd: dist,
      env: {
        ...process.env,
        DEN_ROOT: dist,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: path.join(tmp, "home", ".den"),
        HOME: path.join(tmp, "home"),
        SHELL: "/bin/bash",
        DEN_LOGIN_SHELL: "/bin/bash",
        PORT: String(25900 + Math.floor(Math.random() * 1000)),
        DEN_NO_OPEN: "1",
      },
      stdio: ["ignore", "ignore", "ignore"],
    },
  );
});

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

it("the server reads the login environment when it starts", async () => {
  const until = Date.now() + 40_000;
  while (!statusFile() && Date.now() < until)
    await new Promise((r) => setTimeout(r, 200));
  const found = statusFile();
  expect(found).toBeDefined();
  expect(JSON.parse(fs.readFileSync(path.join(tmp, found!), "utf-8"))).toEqual({
    code: "login_env_loaded",
    shell: "/bin/bash",
  });
}, 60_000);
