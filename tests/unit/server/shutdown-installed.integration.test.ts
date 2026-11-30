import { afterAll, describe, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { resolveServerEntrypoint } from "../../../src/ui/cli/web-command.js";
import { startDenServer, stopServer } from "../../child-servers.js";

const ENGINE = path.resolve(__dirname, "../../..");
const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "den-shutdown-"));

interface Started {
  dist: string;
  server: ChildProcess;
  output: () => string;
}

async function startInstalled(nodeOptions?: string): Promise<Started> {
  const tmp = fs.mkdtempSync(path.join(tmpBase, "case-"));
  const dist = path.join(tmp, "acme");
  fs.mkdirSync(path.join(dist, "config"), { recursive: true });
  fs.writeFileSync(path.join(dist, "den.yml"), "product:\n  name: acme\n");
  fs.writeFileSync(
    path.join(dist, "config", "acme.yml"),
    "environments: [local]\n",
  );
  const installed = path.join(dist, "node_modules", "@monster-orange", "den");
  fs.mkdirSync(installed, { recursive: true });
  for (const entry of ["package.json", "bin", "src", "node_modules"])
    fs.symlinkSync(path.join(ENGINE, entry), path.join(installed, entry));

  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/_ROOT$/.test(k)) delete env[k];
  delete env.DEN_PROFILE;
  const entry = resolveServerEntrypoint(installed);
  const up = await startDenServer(
    entry.cmd,
    entry.args,
    {
      cwd: dist,
      env: {
        ...env,
        ACME_HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        ...(nodeOptions ? { NODE_OPTIONS: nodeOptions } : {}),
      },
    },
    { timeoutMs: 120_000 },
  );
  const server = up.server;
  started.push(server);
  return { dist, server, output: up.out };
}

async function terminate(
  server: ChildProcess,
): Promise<number | null | string> {
  const exited = new Promise<number | null>((r) =>
    server.once("exit", (code) => r(code)),
  );
  server.kill("SIGTERM");
  return Promise.race([
    exited,
    new Promise<string>((r) =>
      setTimeout(() => r("still running"), 60_000).unref(),
    ),
  ]);
}

const started: ChildProcess[] = [];
afterAll(async () => {
  await Promise.all(started.map((s) => stopServer(s, 1_000)));
  fs.rmSync(tmpBase, { recursive: true, force: true });
});

describe("web server shutdown in an installed distribution", () => {
  it("exits on SIGTERM, without an unhandled rejection, when the dist root can no longer be found", async () => {
    const { dist, server, output } = await startInstalled();
    fs.rmSync(path.join(dist, "den.yml"));
    const code = await terminate(server);
    expect(output()).not.toMatch(/unhandled rejection/);
    expect(code).toBe(0);
  }, 200_000);

  it("a SIGTERM the moment it is ready reaches its own handler, however busy it is", async () => {
    const busy = path.join(tmpBase, "busy.mjs");
    fs.writeFileSync(
      busy,
      [
        'if (/server[\\/]index\\.ts$/.test(process.argv[1] ?? "")) {',
        `  (await import("fs")).writeFileSync(${JSON.stringify(path.join(tmpBase, "busy.on"))}, "");`,
        "  setInterval(() => {",
        "    const t = Date.now();",
        "    while (Date.now() - t < 300) {}",
        "  }, 20);",
        "}",
        "",
      ].join("\n"),
    );
    const { server, output } = await startInstalled(
      `--import ${pathToFileURL(busy).href}`,
    );
    const code = await terminate(server);
    expect(fs.existsSync(path.join(tmpBase, "busy.on"))).toBe(true);
    expect(output()).not.toMatch(/unhandled rejection/);
    expect(code).toBe(0);
  }, 200_000);
});
