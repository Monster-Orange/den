import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  bindActorSession,
  mintActorToken,
} from "../../../src/sign-in/actor-token.js";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { denAuth } from "./helpers/den-auth.js";
import { signedIn } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { wsConnect } from "./helpers/ws-client.js";

let s: AgentsPageServer;
let host: HostClient;
let csrf = "";
let cookie = "";
const token: Record<string, string> = {};
const ids: Record<string, string> = {};

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function typeInto(ws: string): Promise<void> {
  const r = await wsConnect(s.port, `/api/sessions/${ids[ws]}/io`, {
    origin: s.base,
    cookie,
    "sec-websocket-protocol": `den.io, den.csrf.${csrf}`,
  });
  if (!r.ok) throw new Error(`upgrade refused: ${r.status}`);
  r.ws.sendText(JSON.stringify({ type: "input", data: "a" }));
  r.ws.sendText(JSON.stringify({ type: "input", data: "b" }));
  await settle(300);
  r.ws.close();
}

const bearer = (ws?: string): Record<string, string> =>
  ws ? { authorization: `Bearer ${token[ws]}` } : denAuth(s.stateDir);

interface Found {
  matches: { line: string; context: string[] }[];
  withheld?: number;
  error?: string;
}

async function search(repo: string, q: string, as?: string): Promise<Found> {
  const r = await fetch(
    `${s.base}/api/logs/search?q=${encodeURIComponent(q)}&targets=${repo}/${repo}`,
    { headers: bearer(as) },
  );
  expect(r.status).toBe(200);
  return ((await r.json()) as { results: Found[] }).results[0];
}

const everyLine = (f: Found): string =>
  f.matches.flatMap((m) => [m.line, ...m.context]).join("\n");

async function tail(repo: string, as?: string): Promise<string> {
  const r = await fetch(
    `${s.base}/api/service/taillog?repo=${repo}&service=${repo}`,
    { headers: bearer(as), signal: AbortSignal.timeout(10_000) },
  );
  expect(r.status).toBe(200);
  return (await r.text())
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => (JSON.parse(l.slice(6)) as { text?: string }).text ?? "")
    .join("\n");
}

beforeAll(async () => {
  s = await startAgentsPageServer();
  const repos = path.join(s.tmp, "repos");
  for (const repo of ["notes", "blog"])
    fs.writeFileSync(
      path.join(repos, repo, "package.json"),
      JSON.stringify({ name: "@monster-orange/den" }),
    );
  host = await connectHost(sessionPaths(s.stateDir).socket);
  for (const ws of ["north", "south"]) {
    const info = await host.start({
      name: `acme-${ws}:shell`,
      cwd: s.wsDir(ws),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    ids[ws] = info.ref.id;
    const agent = await host.start({
      name: `acme-${ws}:planner`,
      cwd: s.wsDir(ws),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    const t = mintActorToken(s.stateDir, {
      agentId: `${ws}-planner`,
      workspace: ws,
      sessionName: `acme-${ws}:planner`,
    });
    bindActorSession(s.stateDir, t.key, agent.ref.id);
    token[ws] = t.token;
  }
  fs.mkdirSync(path.join(s.stateDir, "logs"), { recursive: true });
  fs.writeFileSync(
    path.join(s.stateDir, "logs", "server.log.1"),
    "2026-11-01T00:00:00.000Z warn rotated-needle acme-south:secret\n",
  );
  const signed = await signedIn(s.stateDir, s.base);
  csrf = signed.csrf;
  cookie = signed.cookie;
  await typeInto("north");
  await typeInto("south");
}, 60_000);

afterAll(async () => {
  host?.close();
  await s?.stop();
});

describe("issue 3382: the Den server's own log", () => {
  it("a person's search finds a line the running server wrote, and one in the rotated file", async () => {
    const live = await search("notes", "acme-north:shell");
    expect(live.error).toBeUndefined();
    expect(live.matches.length).toBeGreaterThan(0);
    const old = await search("notes", "rotated-needle");
    expect(old.matches).toHaveLength(1);
  });

  it("tail returns the server's last lines", async () => {
    expect(await tail("notes")).toContain("acme-south:shell");
  });

  it("an agent finds its own project's line once per connection, and no other project's", async () => {
    for (const [as, repo, other] of [
      ["north", "notes", "acme-south"],
      ["south", "blog", "acme-north"],
    ]) {
      const own = await search(repo, `acme-${as}:shell`, as);
      expect(own.matches).toHaveLength(1);
      expect(everyLine(own)).not.toContain(other);
      expect(own.withheld).toBeGreaterThan(0);
      const t = await tail(repo, as);
      expect(t).toContain(`acme-${as}:shell`);
      expect(t).not.toContain(other);
      expect(t).toMatch(/withheld: [1-9]\d*/);
      expect((await search(repo, other, as)).matches).toEqual([]);
    }
  });

  it("the count of withheld lines does not depend on what was asked", async () => {
    const hit = await search("notes", "rotated-needle", "north");
    const miss = await search("notes", "zz-no-such-text", "north");
    expect(hit.matches).toEqual([]);
    expect(hit.withheld).toBeGreaterThan(0);
    expect(hit.withheld).toBe(miss.withheld);
  });

  it("any agent reads the lines that are about Den itself", async () => {
    const f = await search("notes", `port ${s.port}`, "north");
    expect(f.matches.length).toBeGreaterThan(0);
  });

  it("an MCP server limited to one project is held to it even with no agent token", async () => {
    const t = await fetch(
      `${s.base}/api/logs/search?q=acme-&targets=notes/notes&only=north`,
      { headers: bearer() },
    );
    const f = ((await t.json()) as { results: Found[] }).results[0];
    expect(everyLine(f)).toContain("acme-north");
    expect(everyLine(f)).not.toContain("acme-south");
  });
});
