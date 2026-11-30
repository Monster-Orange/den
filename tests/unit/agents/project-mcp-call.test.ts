import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const ENGINE = path.resolve(__dirname, "../../..");
const TSX = path.join(ENGINE, "node_modules", ".bin", "tsx");
const FIRST = "trk_TESTONLY_first_4c1d2e";
const SECOND = "trk_TESTONLY_rotated_8a7b6c";

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
  await cleanupRigs();
});

async function stub(): Promise<{ url: string; seen: (string | undefined)[] }> {
  const seen: (string | undefined)[] = [];
  const s = http.createServer((req, res) => {
    seen.push(req.headers.authorization);
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"jsonrpc":"2.0","id":1,"result":{}}');
  });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
  return {
    url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/mcp`,
    seen,
  };
}

function filesIn(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesIn(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

async function realCli(stubUrl: string) {
  const r = await rig();
  const r0 = r;
  const dist = path.join(r0.dir, "dist");
  const store = path.join(r0.dir, "store");
  fs.mkdirSync(path.join(dist, "config", "local"), { recursive: true });
  fs.mkdirSync(store, { mode: 0o700 });
  fs.writeFileSync(path.join(dist, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(dist, "config", "den.yml"),
    [
      "environments: [local]",
      "github_org: acme",
      "secrets:",
      "  provider: env",
      "  refs:",
      "    tracker_token: { key: TRACKER_TOKEN }",
      "",
    ].join("\n"),
  );
  const servers = [{ name: "tracker", url: stubUrl, bearer: "tracker_token" }];
  fs.writeFileSync(
    path.join(dist, "config", "local", "workspaces.yml"),
    JSON.stringify({
      workspaces: {
        north: { services: {}, agents: { mcp_servers: servers } },
        south: { services: {} },
      },
    }),
  );
  const secretFile = path.join(store, "tracker_token");
  fs.writeFileSync(secretFile, FIRST, { mode: 0o600 });
  const shim = path.join(r0.dir, "bin", "acme-cli");
  fs.writeFileSync(
    shim,
    [
      "#!/bin/sh",
      `TRACKER_TOKEN="$(cat '${secretFile}')" exec '${TSX}' '${path.join(ENGINE, "src", "ui", "cli", "index.ts")}' "$@"`,
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  Object.assign(r.deps, {
    workspaceMcpServers: (ws: string) => (ws === "north" ? servers : undefined),
    mcpServer: () => ({
      command: shim,
      env: {
        PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
        DEN_ROOT: dist,
        DEN_HOME: r0.stateDir,
        DEN_DAEMONS_FILE: path.join(r0.dir, "daemons.json"),
        CI: "1",
      },
    }),
  });
  return { r, secretFile, dist };
}

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const helperOf = (r: Rig, id: string): string =>
  (
    JSON.parse(
      fs.readFileSync(
        path.join(r.stateDir, "agent-files", id, "mcp.json"),
        "utf-8",
      ),
    ) as { mcpServers: Record<string, { headersHelper?: string }> }
  ).mcpServers.tracker?.headersHelper ?? "";

const runHelper = (helper: string, env: NodeJS.ProcessEnv | undefined) =>
  spawnSync("/bin/sh", ["-c", helper], {
    encoding: "utf8",
    env: env as NodeJS.ProcessEnv,
    timeout: 60_000,
  });

describe("issue 335: the bearer reaches the server at call time", () => {
  it("the helper's header goes on the call; a rotated secret is on the next one; no file, env or log holds it", async () => {
    const s = await stub();
    const { r, secretFile } = await realCli(s.url);
    expect(
      await agents(r, "start", "-w", "north", "--persona", "planner"),
    ).toBe(0);
    expect(
      await agents(r, "start", "-w", "south", "--persona", "reviewer"),
    ).toBe(0);
    const helper = helperOf(r, "planner");
    expect(helper).not.toBe("");
    const env = r.made[0].opts.env as NodeJS.ProcessEnv;

    const call = async () => {
      const h = runHelper(helper, env);
      expect([h.status, h.stderr]).toEqual([0, ""]);
      const headers = JSON.parse(h.stdout) as Record<string, string>;
      await fetch(s.url, { method: "POST", headers, body: "{}" });
      return h;
    };
    const one = await call();
    fs.writeFileSync(secretFile, SECOND);
    const two = await call();
    expect(s.seen).toEqual([`Bearer ${FIRST}`, `Bearer ${SECOND}`]);

    const b = runHelper(helper, r.made[1].opts.env as NodeJS.ProcessEnv);
    expect(b.status).toBe(1);
    expect(b.stderr).toContain('project south has no MCP server "tracker"');

    await settle();
    const leaks = (t: string) => t.includes(FIRST) || t.includes(SECOND);
    expect(leaks(one.stderr + two.stderr + b.stdout + b.stderr)).toBe(false);
    expect(leaks(helper)).toBe(false);
    for (const p of r.made) {
      expect(leaks(p.args.join(" "))).toBe(false);
      expect(leaks(JSON.stringify(p.opts.env ?? {}))).toBe(false);
    }
    for (const f of filesIn(r.stateDir))
      expect([f, leaks(fs.readFileSync(f, "utf-8"))]).toEqual([f, false]);
    expect(leaks([...r.out, ...r.err].join("\n"))).toBe(false);
  }, 120_000);
});
