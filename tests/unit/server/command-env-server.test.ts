import { afterAll, beforeAll, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import {
  bindActorSession,
  mintActorToken,
} from "../../../src/sign-in/actor-token.js";
import { spawnServer, stopServer } from "../../child-servers.js";
import { listLive } from "../../live-listing.js";

const ENGINE = path.resolve(__dirname, "../../..");
const PORT = 26900 + Math.floor(Math.random() * 1000);
const DONE = "END_OF_ENV";
let tmp: string;
let server: ChildProcess | undefined;

const write = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const statusFile = (): string | undefined =>
  listLive(tmp).find((f) => path.basename(f) === "login-env.json");

const until = async (ready: () => Promise<boolean>): Promise<void> => {
  const end = Date.now() + 40_000;
  while (Date.now() < end) {
    if (await ready().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("server_not_ready");
};

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-env-srv-")));
  const dist = path.join(tmp, "dist");
  const home = path.join(tmp, "home");
  const repo = path.join(tmp, "shop");
  write(path.join(dist, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(dist, "config", "den.yml"),
    `web:\n  port: ${PORT}\nenvironments:\n  - dev\n`,
  );
  write(
    path.join(dist, "config", "local", "registered-repos.json"),
    JSON.stringify([repo]),
  );
  write(
    path.join(repo, ".den.yml"),
    [
      "name: shop",
      "services:",
      "  api:",
      "    logs:",
      "      local:",
      "        type: shell",
      `        cmd: "env; echo ${DONE}; sleep 20"`,
      "",
    ].join("\n"),
  );
  write(
    path.join(home, ".bash_profile"),
    "export CASE_PROFILE_PLAIN=a\nexport CASE_PROFILE_TOKEN=b\n",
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
        DEN_HOME: path.join(home, ".den"),
        HOME: home,
        SHELL: "/bin/bash",
        DEN_LOGIN_SHELL: "/bin/bash",
        PORT: String(PORT),
        DEN_NO_OPEN: "1",
        CASE_PROC_PLAIN: "c",
        CASE_PROC_SECRET: "d",
        OP_SERVICE_ACCOUNT_TOKEN: "e",
      },
      stdio: ["ignore", "ignore", "ignore"],
    },
  );
  await until(async () => !!statusFile());
  await until(
    async () => (await fetch(`http://127.0.0.1:${PORT}/`)).status > 0,
  );
}, 90_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

it("a manifest log command runs with the project's environment", async () => {
  const stop = new AbortController();
  const stateDir = path.join(tmp, path.dirname(statusFile()!));
  const { token, key } = mintActorToken(stateDir, {
    agentId: "probe",
    workspace: "default",
    sessionName: "probe",
  });
  write(
    path.join(stateDir, "sessions", "probe.json"),
    JSON.stringify({ pid: process.pid }),
  );
  bindActorSession(stateDir, key, "probe");
  const res = await fetch(
    `http://127.0.0.1:${PORT}/api/service/logs?repo=shop&service=api`,
    { signal: stop.signal, headers: { authorization: `Bearer ${token}` } },
  );
  expect(res.status).toBe(200);
  const reader = res.body!.getReader();
  let text = "";
  while (!text.includes(`"text":"${DONE}"`)) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  stop.abort();
  const names = [...text.matchAll(/"text":"([A-Za-z_][A-Za-z0-9_]*)=/g)].map(
    (m) => m[1],
  );
  expect(
    names.filter((n) =>
      [
        "CASE_PROC_SECRET",
        "CASE_PROFILE_TOKEN",
        "OP_SERVICE_ACCOUNT_TOKEN",
      ].includes(n),
    ),
  ).toEqual([]);
  expect(names).toEqual(
    expect.arrayContaining(["CASE_PROC_PLAIN", "CASE_PROFILE_PLAIN"]),
  );
}, 60_000);
