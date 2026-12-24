import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import type * as http from "http";
import * as os from "os";
import * as path from "path";
import { Readable } from "stream";
import {
  agentReadsRoute,
  type ReadsRouteDeps,
} from "../../../src/agents/agent-reads-routes.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";

let tmp: string;
let home: string;
let restarted: string[];

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-reads-")));
  home = path.join(tmp, "home");
  fs.mkdirSync(path.join(home, "logs"), { recursive: true });
  fs.mkdirSync(path.join(home, ".ssh"));
  fs.mkdirSync(path.join(tmp, "state"));
  restarted = [];
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const deps = (over: Partial<ReadsRouteDeps> = {}): ReadsRouteDeps => ({
  stateDir: path.join(tmp, "state"),
  home,
  projectExists: (ws) => ws === "den",
  agentsOf: () => [{ id: "builder", name: "Builder" }],
  isAgent: () => false,
  restart: async (id) => void restarted.push(id),
  stopped: () => false,
  log: () => undefined,
  now: () => "2026-12-23T00:00:00.000Z",
  ...over,
});

async function call(method: string, body?: unknown, over = {}, ws = "den") {
  const req = Object.assign(
    Readable.from(body === undefined ? [] : [JSON.stringify(body)]),
    { method, headers: {} },
  ) as unknown as http.IncomingMessage;
  let status = 200;
  let out = "";
  const res = {
    setHeader: () => undefined,
    writeHead: (s: number) => {
      status = s;
      return res;
    },
    end: (s: string) => void (out = s),
    set statusCode(s: number) {
      status = s;
    },
  } as unknown as http.ServerResponse;
  await agentReadsRoute(req, res, ws, deps(over));
  return { status, body: JSON.parse(out) };
}

describe("the route (issue 3379)", () => {
  it("/api/workspaces/:ws/agent-reads answers through the agent routes", async () => {
    let status = 0;
    const res = {
      setHeader: () => undefined,
      writeHead: (s: number) => {
        status = s;
        return res;
      },
      end: () => undefined,
      set statusCode(s: number) {
        status = s;
      },
    } as unknown as http.ServerResponse;
    const handled = await handleAgentRoutes(
      { method: "GET", headers: {} } as http.IncomingMessage,
      res,
      "/api/workspaces/nope/agent-reads",
      {
        agents: {
          stateDir: () => path.join(tmp, "state"),
          workspaceExists: () => false,
        },
      },
    );
    expect([handled, status]).toEqual([true, 404]);
  });
});

describe("a project's extra places to read (issue 3379)", () => {
  const logs = () => path.join(home, "logs");

  it("a person adds one, sees it, removes it; the agent restarts each time", async () => {
    expect(
      (await call("POST", { agent: "builder", path: "~/logs" })).status,
    ).toBe(200);
    expect((await call("GET")).body.agents).toEqual([
      {
        id: "builder",
        name: "Builder",
        reads: [
          {
            path: logs(),
            shown: "~/logs",
            by: "person",
            at: "2026-12-23T00:00:00.000Z",
          },
        ],
      },
    ]);
    await call("POST", { agent: "builder", path: logs(), remove: true });
    expect((await call("GET")).body.agents[0].reads).toEqual([]);
    expect(restarted).toEqual(["builder", "builder"]);
  });

  it("a link is kept as the place it leads to (3424)", async () => {
    fs.symlinkSync(logs(), path.join(home, "shortcut"));
    await call("POST", { agent: "builder", path: "~/shortcut" });
    expect((await call("GET")).body.agents[0].reads[0].path).toBe(logs());
  });

  it("a place no setting can open is refused", async () => {
    const r = await call("POST", { agent: "builder", path: "~/.ssh" });
    expect([r.status, r.body.code]).toEqual([400, "grant_closed"]);
  });

  it("an agent can't add one", async () => {
    const r = await call(
      "POST",
      { agent: "builder", path: "~/logs" },
      { isAgent: () => true },
    );
    expect([r.status, r.body.code]).toEqual([403, "person_only"]);
    expect(restarted).toEqual([]);
  });

  it.each([
    ["an unknown project", "nope", { agent: "builder", path: "~/logs" }],
    ["an unknown agent", "den", { agent: "who", path: "~/logs" }],
  ])("%s", async (_n, ws, body) => {
    expect((await call("POST", body, {}, ws)).status).toBe(404);
  });
});

describe("the restart after a change in Settings (issue 3379)", () => {
  const add = (over: Partial<ReadsRouteDeps>) =>
    call("POST", { agent: "builder", path: "~/logs" }, over);

  it("is not waited for: the save answers while the agent is busy", async () => {
    const out = await add({ restart: () => new Promise(() => undefined) });
    expect([out.status, out.body.ok]).toEqual([200, true]);
  }, 2_000);

  it("is logged, naming the agent, when it fails", async () => {
    const logged: string[] = [];
    await add({
      restart: () => Promise.reject(new Error("no_pty")),
      log: (l) => void logged.push(l),
    });
    await new Promise((ok) => setImmediate(ok));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("builder");
    expect(logged[0]).toContain("no_pty");
  });

  it("does not start a stopped agent", async () => {
    await add({ stopped: () => true });
    await call(
      "POST",
      { agent: "builder", path: "~/logs", remove: true },
      { stopped: () => true },
    );
    expect(restarted).toEqual([]);
  });
});
