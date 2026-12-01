import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { startDenServer, stopServer } from "../../child-servers.js";

const ENGINE = path.resolve(__dirname, "../../..");
const REPOS = ["shop", "billing", "search", "ledger"];
const GIT_DELAY_S = 0.4;
const BLOCKED_MS = REPOS.length * GIT_DELAY_S * 1000 - 100;
let tmp = "";
let port = 0;
let server: ChildProcess;
let gitLog = "";
const lookups = (): number =>
  fs.existsSync(gitLog)
    ? fs.readFileSync(gitLog, "utf-8").split("\n").filter(Boolean).length
    : 0;

function write(file: string, content: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

function timed(
  p: string,
): Promise<{ ms: number; status: number; body: string }> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const req = http.get(
      { host: "127.0.0.1", port, path: p, timeout: 15_000, agent: false },
      (res) => {
        let body = "";
        res.on("data", (d: Buffer) => (body += d.toString()));
        res.on("end", () =>
          resolve({
            ms: Date.now() - started,
            status: res.statusCode ?? 0,
            body,
          }),
        );
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`timeout: ${p}`)));
  });
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-services-"));
  const root = path.join(tmp, "dist");
  const repos = path.join(tmp, "repos");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(path.join(root, "config", "den.yml"), "environments: [local]\n");
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    REPOS.map((n) => `${n}:\n  gh: acme/${n}\n`).join(""),
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: default",
      "workspaces:",
      "  default:",
      "    services:",
      ...REPOS.flatMap((n) => [
        `      ${n}:`,
        "        mode: dev-managed",
        `        path: ${path.join(repos, n)}`,
      ]),
      "",
    ].join("\n"),
  );
  for (const n of REPOS)
    write(
      path.join(repos, n, ".den.yml"),
      `name: ${n}\nservices:\n  api:\n    commands:\n      local:\n        up: "true"\n`,
    );

  const realGit = fs.existsSync("/usr/bin/git") ? "/usr/bin/git" : "git";
  const shimDir = path.join(tmp, "shim");
  gitLog = path.join(tmp, "git-branch-lookups.log");
  write(
    path.join(shimDir, "git"),
    [
      "#!/bin/sh",
      'case "$*" in',
      `  *"rev-parse --abbrev-ref HEAD"*) echo "$PWD" >> ${gitLog}; sleep ${GIT_DELAY_S}; echo main; exit 0 ;;`,
      "esac",
      `exec ${realGit} "$@"`,
      "",
    ].join("\n"),
    0o755,
  );

  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${shimDir}:${process.env.PATH ?? ""}`,
        DEN_ROOT: root,
        DEN_HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
      },
    },
  );
  server = started.server;
  port = started.port;
}, 30_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("/api/services does not block the server", () => {
  it("server-info answers quickly while a slow services build is in flight", async () => {
    const services = timed("/api/services?refresh=1");
    await new Promise((r) => setTimeout(r, 100));
    const info = await timed("/api/server-info");
    const done = await services;

    expect(done.status).toBe(200);
    const list = JSON.parse(done.body) as { repo: string; branch: string }[];
    expect(list.map((s) => s.repo).sort()).toEqual([...REPOS].sort());
    expect(list.every((s) => s.branch === "main")).toBe(true);
    expect(done.ms).toBeGreaterThanOrEqual(GIT_DELAY_S * 1000);
    expect(info.status).toBe(200);
    expect(info.ms).toBeLessThan((BLOCKED_MS * 2) / 3);
  }, 20_000);

  it("concurrent services requests share one build", async () => {
    const before = lookups();
    const all = await Promise.all(
      [1, 2, 3].map(() => timed("/api/services?workspace=default")),
    );
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(new Set(all.map((r) => r.body)).size).toBe(1);
    expect(lookups() - before).toBe(REPOS.length);
  }, 20_000);
});
